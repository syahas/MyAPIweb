package controller

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"github.com/wechatpay-apiv3/wechatpay-go/core"
	"github.com/wechatpay-apiv3/wechatpay-go/core/auth/verifiers"
	"github.com/wechatpay-apiv3/wechatpay-go/core/notify"
	"github.com/wechatpay-apiv3/wechatpay-go/core/option"
	"github.com/wechatpay-apiv3/wechatpay-go/services/payments/native"
	"github.com/wechatpay-apiv3/wechatpay-go/utils"
)

type wechatMerchant struct {
	appID, mchID, serial, privatePath, publicID, publicPath, apiKey string
}

func wechatConfig() wechatMerchant {
	return wechatMerchant{
		appID:       strings.TrimSpace(os.Getenv("WECHATPAY_APP_ID")),
		mchID:       strings.TrimSpace(os.Getenv("WECHATPAY_MCH_ID")),
		serial:      strings.TrimSpace(os.Getenv("WECHATPAY_CERT_SERIAL")),
		privatePath: os.Getenv("WECHATPAY_PRIVATE_KEY_PATH"),
		publicID:    strings.TrimSpace(os.Getenv("WECHATPAY_PUBLIC_KEY_ID")),
		publicPath:  os.Getenv("WECHATPAY_PUBLIC_KEY_PATH"),
		apiKey:      os.Getenv("WECHATPAY_API_V3_KEY"),
	}
}

func (wx wechatMerchant) ready() bool {
	return wx.appID != "" && wx.mchID != "" && wx.serial != "" && wx.privatePath != "" &&
		wx.publicID != "" && wx.publicPath != "" && len(wx.apiKey) == 32
}

// Native 下单金额使用整数分，微信返回的 code_url 仅供钱包在本地生成二维码。
func (wx wechatMerchant) prepay(ctx context.Context, tradeNo, money string, httpClient *http.Client) (map[string]string, error) {
	callback, err := url.Parse(strings.TrimRight(service.GetCallbackAddress(), "/") + "/api/wechatpay/notify")
	if err != nil || callback.Scheme != "https" || callback.Hostname() == "" || callback.User != nil || callback.RawQuery != "" || callback.Fragment != "" || strings.HasSuffix(callback.Hostname(), ".invalid") {
		return nil, errors.New("invalid WeChat Pay notification URL")
	}
	amount, err := decimal.NewFromString(money)
	if err != nil || !amount.IsPositive() || amount.GreaterThan(decimal.New(2147483647, -2)) || !amount.Equal(amount.Round(2)) {
		return nil, errors.New("invalid WeChat Pay amount")
	}
	privateKey, err := utils.LoadPrivateKeyWithPath(wx.privatePath)
	if err != nil || privateKey.N.BitLen() != 2048 {
		return nil, errors.New("invalid WeChat Pay merchant key")
	}
	publicKey, err := utils.LoadPublicKeyWithPath(wx.publicPath)
	if err != nil || publicKey.N.BitLen() < 2048 {
		return nil, errors.New("invalid WeChat Pay public key")
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	client, err := core.NewClient(ctx, option.WithWechatPayPublicKeyAuthCipher(wx.mchID, wx.serial, privateKey, wx.publicID, publicKey), option.WithHTTPClient(httpClient))
	if err != nil {
		return nil, errors.New("failed to initialize WeChat Pay")
	}
	api := native.NativeApiService{Client: client}
	expires := time.Now().Add(10 * time.Minute)
	resp, _, err := api.Prepay(ctx, native.PrepayRequest{
		Appid: &wx.appID, Mchid: &wx.mchID, Description: core.String("New API top-up"), OutTradeNo: &tradeNo,
		NotifyUrl: core.String(callback.String()), TimeExpire: &expires,
		Amount: &native.Amount{Total: core.Int64(amount.Shift(2).IntPart()), Currency: core.String("CNY")},
	})
	if err != nil || resp == nil || resp.CodeUrl == nil || !strings.HasPrefix(*resp.CodeUrl, "weixin://wxpay/") {
		return nil, errors.New("WeChat Pay Native prepay failed")
	}
	return map[string]string{"code_url": *resp.CodeUrl, "money": money, "expires_at": expires.Format(time.RFC3339)}, nil
}

type wechatTransaction struct {
	AppID         string `json:"appid"`
	MchID         string `json:"mchid"`
	TradeNo       string `json:"out_trade_no"`
	TransactionID string `json:"transaction_id"`
	State         string `json:"trade_state"`
	TradeType     string `json:"trade_type"`
	Amount        struct {
		Total    int64  `json:"total"`
		Currency string `json:"currency"`
	} `json:"amount"`
}

// SDK 验证微信公钥 ID、时间戳和签名，再使用 APIv3 密钥解密通知。
func (wx wechatMerchant) verifyPayment(req *http.Request) (*wechatTransaction, error) {
	invalid := errors.New("invalid WeChat Pay notification")
	if wx.appID == "" || wx.mchID == "" || wx.publicID == "" || len(wx.apiKey) != 32 {
		return nil, invalid
	}
	key, err := utils.LoadPublicKeyWithPath(wx.publicPath)
	if err != nil || key.N.BitLen() < 2048 {
		return nil, invalid
	}
	handler, err := notify.NewRSANotifyHandler(wx.apiKey, verifiers.NewSHA256WithRSAPubkeyVerifier(wx.publicID, *key))
	if err != nil {
		return nil, invalid
	}
	var tx wechatTransaction
	event, err := handler.ParseNotifyRequest(req.Context(), req, &tx)
	if err != nil || event.EventType != "TRANSACTION.SUCCESS" || event.Resource.OriginalType != "transaction" ||
		tx.AppID != wx.appID || tx.MchID != wx.mchID || tx.TradeType != "NATIVE" || tx.State != "SUCCESS" ||
		tx.TransactionID == "" || tx.TradeNo == "" || tx.Amount.Currency != "CNY" || tx.Amount.Total <= 0 {
		return nil, invalid
	}
	return &tx, nil
}

func WechatPayNotify(c *gin.Context) {
	tx, err := wechatConfig().verifyPayment(c.Request)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": "FAIL", "message": "Invalid notification"})
		return
	}
	LockOrder(tx.TradeNo)
	defer UnlockOrder(tx.TradeNo)
	if _, err = model.RechargeWechat(tx.TradeNo, tx.Amount.Total, c.ClientIP()); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": "FAIL", "message": "Could not credit order"})
		return
	}
	c.Status(http.StatusNoContent)
}
