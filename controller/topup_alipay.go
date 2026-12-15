package controller

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"io"
	"maps"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"

	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

const alipayNotifyPath = "/api/alipay/notify"

func alipayAppID() string {
	return strings.TrimSpace(os.Getenv("ALIPAY_APP_ID"))
}

func alipayConfigured() bool {
	return alipayAppID() != "" &&
		strings.TrimSpace(os.Getenv("ALIPAY_SELLER_ID")) != "" &&
		strings.TrimSpace(os.Getenv("ALIPAY_APP_PRIVATE_KEY")) != "" &&
		strings.TrimSpace(os.Getenv("ALIPAY_PUBLIC_KEY")) != ""
}

// requestAlipayPagePay 通过电脑网站支付接口生成前端要提交的签名表单。
func requestAlipayPagePay(tradeNo, payMoney string) (string, map[string]string, error) {
	notifyURL := strings.TrimRight(service.GetCallbackAddress(), "/") + alipayNotifyPath
	callback, err := url.Parse(notifyURL)
	if err != nil || callback.Scheme != "https" || callback.Hostname() == "" ||
		callback.User != nil || callback.RawQuery != "" || callback.Fragment != "" {
		return "", nil, errors.New("Alipay requires an absolute HTTPS notification URL")
	}

	bizContent, err := common.Marshal(map[string]string{
		"out_trade_no": tradeNo,
		"product_code": "FAST_INSTANT_TRADE_PAY",
		"total_amount": payMoney,
		"subject":      "New API top-up",
	})
	if err != nil {
		return "", nil, err
	}
	protocolParams := map[string]string{
		"app_id":     alipayAppID(),
		"method":     "alipay.trade.page.pay",
		"format":     "JSON",
		"charset":    "utf-8",
		"sign_type":  "RSA2",
		"timestamp":  time.Now().In(time.FixedZone("CST", 8*60*60)).Format("2006-01-02 15:04:05"),
		"version":    "1.0",
		"notify_url": notifyURL,
		"return_url": paymentReturnPath("/wallet?payment_order=" + url.QueryEscape(tradeNo)),
	}
	// 支付宝网页接口的公共参数放在 URL 查询串，业务参数放在 POST 表单，两部分一起签名。
	form := map[string]string{"biz_content": string(bizContent)}
	signedParams := maps.Clone(protocolParams)
	maps.Copy(signedParams, form)
	gateway, err := signAlipayRequest(signedParams)
	if err != nil {
		return "", nil, err
	}
	protocolParams["sign"] = signedParams["sign"]
	query := make(url.Values, len(protocolParams))
	for key, value := range protocolParams {
		query.Set(key, value)
	}
	return gateway + "?" + query.Encode(), form, nil
}

func signAlipayRequest(signedParams map[string]string) (string, error) {
	privateKeyDER, err := decodeAlipayKey(os.Getenv("ALIPAY_APP_PRIVATE_KEY"))
	if err != nil {
		return "", errors.New("invalid Alipay application private key encoding")
	}
	privateKey, err := x509.ParsePKCS1PrivateKey(privateKeyDER)
	if err != nil {
		parsed, parseErr := x509.ParsePKCS8PrivateKey(privateKeyDER)
		privateKey, _ = parsed.(*rsa.PrivateKey)
		if parseErr != nil || privateKey == nil {
			return "", errors.New("invalid Alipay RSA application private key")
		}
	}
	if privateKey.N.BitLen() < 2048 {
		return "", errors.New("Alipay RSA2 requires an application key of at least 2048 bits")
	}
	if _, err := alipayPublicKey(); err != nil {
		return "", err
	}

	digest := alipaySigningDigest(signedParams)
	signature, err := rsa.SignPKCS1v15(nil, privateKey, crypto.SHA256, digest[:])
	if err != nil {
		return "", err
	}
	signedParams["sign"] = base64.StdEncoding.EncodeToString(signature)

	gateway := "https://openapi.alipay.com/gateway.do"
	if common.GetEnvOrDefaultBool("ALIPAY_SANDBOX", false) {
		gateway = "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
	}
	return gateway, nil
}

// AlipayNotify 校验支付宝的异步通知，并对已经付款的充值订单执行幂等入账。
func AlipayNotify(c *gin.Context) {
	if !alipayConfigured() || c.Request.ParseForm() != nil {
		c.String(http.StatusOK, "fail")
		return
	}
	params := make(map[string]string, len(c.Request.PostForm))
	for key, values := range c.Request.PostForm {
		if len(values) != 1 {
			c.String(http.StatusOK, "fail")
			return
		}
		params[key] = values[0]
	}
	if !verifyAlipayNotification(params) ||
		params["app_id"] != alipayAppID() ||
		params["seller_id"] != strings.TrimSpace(os.Getenv("ALIPAY_SELLER_ID")) {
		c.String(http.StatusOK, "fail")
		return
	}
	switch params["trade_status"] {
	case "TRADE_SUCCESS", "TRADE_FINISHED":
		tradeNo := params["out_trade_no"]
		amount, err := decimal.NewFromString(params["total_amount"])
		if err != nil || !amount.IsPositive() || tradeNo == "" || params["trade_no"] == "" {
			c.String(http.StatusOK, "fail")
			return
		}
		LockOrder(tradeNo)
		defer UnlockOrder(tradeNo)
		if _, err := model.RechargeAlipay(tradeNo, amount, c.ClientIP()); err != nil {
			logger.LogWarn(c.Request.Context(), common.LogText("Alipay top-up notification failed trade_no=%q: %s", tradeNo, err.Error()))
			c.String(http.StatusOK, "fail")
			return
		}
	}
	c.String(http.StatusOK, "success")
}

// QueryAlipayTopUp 只允许登录用户查询自己的直连订单。浏览器回跳参数不作为付款凭据。
func QueryAlipayTopUp(c *gin.Context) {
	var req struct {
		TradeNo string `json:"trade_no"`
	}
	if c.ShouldBindJSON(&req) != nil || req.TradeNo == "" || len(req.TradeNo) > 64 {
		c.AbortWithStatus(http.StatusBadRequest)
		return
	}
	order := model.GetTopUpByTradeNo(req.TradeNo)
	if order == nil || order.TradeNo != req.TradeNo || order.UserId != c.GetInt("id") || order.PaymentProvider != model.PaymentProviderAlipay || order.PaymentMethod != model.PaymentMethodAlipay {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	status := order.Status
	if status == common.TopUpStatusPending {
		var err error
		status, err = reconcileAlipayOrder(c.Request.Context(), order.TradeNo, c.ClientIP())
		if err != nil {
			logger.LogWarn(c.Request.Context(), common.LogText("Alipay reconciliation failed order_id=%d", order.Id))
			c.AbortWithStatus(http.StatusBadGateway)
			return
		}
	}
	common.ApiSuccess(c, gin.H{"trade_no": order.TradeNo, "status": status})
}

func reconcileAlipayOrder(ctx context.Context, tradeNo, ip string) (string, error) {
	if !alipayConfigured() {
		return "", errors.New("Alipay is not configured")
	}
	biz, err := common.Marshal(map[string]string{"out_trade_no": tradeNo})
	if err != nil {
		return "", err
	}
	params := map[string]string{
		"app_id": alipayAppID(), "method": "alipay.trade.query", "format": "JSON", "charset": "utf-8", "sign_type": "RSA2", "version": "1.0",
		"timestamp":   time.Now().In(time.FixedZone("CST", 8*60*60)).Format("2006-01-02 15:04:05"),
		"biz_content": string(biz),
	}
	gateway, err := signAlipayRequest(params)
	if err != nil {
		return "", err
	}
	form := make(url.Values, len(params))
	for k, v := range params {
		form.Set(k, v)
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, gateway, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded;charset=utf-8")
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	const maxResponse = 1 << 20
	body, err := io.ReadAll(io.LimitReader(response.Body, maxResponse+1))
	if err != nil || response.StatusCode != http.StatusOK || len(body) > maxResponse {
		return "", errors.New("invalid Alipay HTTP response")
	}
	status, amount, err := verifyAlipayQuery(body, tradeNo)
	if err != nil || status != common.TopUpStatusSuccess {
		return status, err
	}
	// 网络请求结束后再加锁，与异步回调共用订单行锁和同一笔入账事务。
	LockOrder(tradeNo)
	defer UnlockOrder(tradeNo)
	_, err = model.RechargeAlipay(tradeNo, amount, ip)
	return status, err
}

func verifyAlipayQuery(body []byte, tradeNo string) (string, decimal.Decimal, error) {
	invalid := errors.New("invalid Alipay query result")
	var envelope struct {
		Response common.RawMessage `json:"alipay_trade_query_response"`
		Sign     string            `json:"sign"`
	}
	if common.Unmarshal(body, &envelope) != nil || len(envelope.Response) == 0 {
		return "", decimal.Zero, invalid
	}
	// 验签必须使用返回节点的原始字节，重新序列化会改变字段顺序和转义。
	signature, err := base64.StdEncoding.DecodeString(envelope.Sign)
	if err != nil {
		return "", decimal.Zero, invalid
	}
	key, err := alipayPublicKey()
	digest := sha256.Sum256(envelope.Response)
	if err != nil || rsa.VerifyPKCS1v15(key, crypto.SHA256, digest[:], signature) != nil {
		return "", decimal.Zero, invalid
	}
	var result struct {
		Code        string `json:"code"`
		SubCode     string `json:"sub_code"`
		Status      string `json:"trade_status"`
		Order       string `json:"out_trade_no"`
		Transaction string `json:"trade_no"`
		Total       string `json:"total_amount"`
		Seller      string `json:"seller_id"`
		AppID       string `json:"app_id"`
	}
	if common.Unmarshal(envelope.Response, &result) != nil {
		return "", decimal.Zero, invalid
	}
	if result.Code == "40004" && result.SubCode == "ACQ.TRADE_NOT_EXIST" {
		return common.TopUpStatusPending, decimal.Zero, nil
	}
	if result.Code != "10000" || result.Order != tradeNo || result.Transaction == "" ||
		(result.Seller != "" && result.Seller != strings.TrimSpace(os.Getenv("ALIPAY_SELLER_ID"))) ||
		(result.AppID != "" && result.AppID != alipayAppID()) {
		return "", decimal.Zero, invalid
	}
	switch result.Status {
	case "WAIT_BUYER_PAY":
		return common.TopUpStatusPending, decimal.Zero, nil
	case "TRADE_CLOSED":
		return common.TopUpStatusFailed, decimal.Zero, nil
	case "TRADE_SUCCESS", "TRADE_FINISHED":
		amount, err := decimal.NewFromString(result.Total)
		if err != nil || !amount.IsPositive() {
			return "", decimal.Zero, invalid
		}
		return common.TopUpStatusSuccess, amount, nil
	default:
		return "", decimal.Zero, invalid
	}
}

func verifyAlipayNotification(params map[string]string) bool {
	if params["sign_type"] != "RSA2" {
		return false
	}
	signature, err := base64.StdEncoding.DecodeString(params["sign"])
	if err != nil {
		return false
	}
	publicKey, err := alipayPublicKey()
	if err != nil {
		return false
	}
	// 异步回调的签名原文不包含 sign 和 sign_type。
	signedParams := maps.Clone(params)
	delete(signedParams, "sign")
	delete(signedParams, "sign_type")
	digest := alipaySigningDigest(signedParams)
	return rsa.VerifyPKCS1v15(publicKey, crypto.SHA256, digest[:], signature) == nil
}

func alipaySigningDigest(params map[string]string) [sha256.Size]byte {
	parts := make([]string, 0, len(params))
	for _, key := range slices.Sorted(maps.Keys(params)) {
		if value := params[key]; value != "" {
			parts = append(parts, key+"="+value)
		}
	}
	return sha256.Sum256([]byte(strings.Join(parts, "&")))
}

func alipayPublicKey() (*rsa.PublicKey, error) {
	der, err := decodeAlipayKey(os.Getenv("ALIPAY_PUBLIC_KEY"))
	if err != nil {
		return nil, errors.New("invalid Alipay public key encoding")
	}
	parsed, err := x509.ParsePKIXPublicKey(der)
	key, _ := parsed.(*rsa.PublicKey)
	if err != nil || key == nil || key.N.BitLen() < 2048 {
		return nil, errors.New("invalid Alipay RSA2 public key")
	}
	return key, nil
}

func decodeAlipayKey(value string) ([]byte, error) {
	value = strings.ReplaceAll(strings.TrimSpace(value), "\\n", "\n")
	if block, _ := pem.Decode([]byte(value)); block != nil {
		return block.Bytes, nil
	}
	return base64.StdEncoding.DecodeString(value)
}
