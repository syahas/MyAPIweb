package controller

import (
	"bytes"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestAlipayQueryRequiresSignedMatchingPayment(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	pub, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	require.NoError(t, err)
	t.Setenv("ALIPAY_PUBLIC_KEY", base64.StdEncoding.EncodeToString(pub))
	t.Setenv("ALIPAY_SELLER_ID", "seller")
	signed := func(raw string) []byte {
		h := sha256.Sum256([]byte(raw))
		sig, err := rsa.SignPKCS1v15(nil, key, crypto.SHA256, h[:])
		require.NoError(t, err)
		return []byte(`{"alipay_trade_query_response":` + raw + `,"sign":"` + base64.StdEncoding.EncodeToString(sig) + `"}`)
	}
	const paid = `{"code":"10000", "trade_status":"TRADE_SUCCESS","out_trade_no":"order","trade_no":"tx","total_amount":"7.30"}`
	status, amount, err := verifyAlipayQuery(signed(paid), "order")
	require.NoError(t, err)
	require.Equal(t, common.TopUpStatusSuccess, status)
	require.Equal(t, "7.30", amount.StringFixed(2))
	for _, bad := range [][]byte{
		bytes.Replace(signed(paid), []byte("7.30"), []byte("0.01"), 1),
		signed(strings.Replace(paid, "order", "other", 1)),
		signed(strings.Replace(paid, "7.30", "0", 1)),
		signed(strings.Replace(paid, `"code":`, `"seller_id":"wrong","code":`, 1)),
		[]byte(`{"alipay_trade_query_response":` + paid + `}`),
	} {
		_, _, err := verifyAlipayQuery(bad, "order")
		require.Error(t, err)
	}
	for remote, local := range map[string]string{"WAIT_BUYER_PAY": common.TopUpStatusPending, "TRADE_CLOSED": common.TopUpStatusFailed, "TRADE_FINISHED": common.TopUpStatusSuccess} {
		status, _, err := verifyAlipayQuery(signed(strings.Replace(paid, "TRADE_SUCCESS", remote, 1)), "order")
		require.NoError(t, err)
		require.Equal(t, local, status)
	}
}

func TestQueryAlipayTopUpRestrictsOwnerAndProvider(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	old := model.DB
	model.DB = db
	t.Cleanup(func() { model.DB = old; _ = sqlDB.Close() })
	require.NoError(t, db.AutoMigrate(&model.TopUp{}))
	for _, provider := range []string{"alipay", "epay"} {
		require.NoError(t, db.Create(&model.TopUp{TradeNo: provider, UserId: 1, PaymentMethod: "alipay", PaymentProvider: provider, Status: common.TopUpStatusSuccess}).Error)
	}
	for _, tc := range []struct {
		user  int
		order string
		code  int
	}{{1, "alipay", 200}, {2, "alipay", 404}, {1, "epay", 404}, {1, "unknown", 404}} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/api/user/alipay/query", strings.NewReader(`{"trade_no":"`+tc.order+`"}`))
		c.Set("id", tc.user)
		QueryAlipayTopUp(c)
		require.Equal(t, tc.code, w.Code)
	}
}

func TestRequestAlipayPagePayBuildsSignedCheckoutForm(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	publicKey, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	require.NoError(t, err)
	t.Setenv("ALIPAY_APP_ID", "sandbox-app")
	t.Setenv("ALIPAY_APP_PRIVATE_KEY", base64.StdEncoding.EncodeToString(x509.MarshalPKCS1PrivateKey(key)))
	t.Setenv("ALIPAY_PUBLIC_KEY", base64.StdEncoding.EncodeToString(publicKey))
	t.Setenv("ALIPAY_SANDBOX", "true")
	previousCallback, previousServer := operation_setting.CustomCallbackAddress, system_setting.ServerAddress
	t.Cleanup(func() {
		operation_setting.CustomCallbackAddress = previousCallback
		system_setting.ServerAddress = previousServer
	})
	operation_setting.CustomCallbackAddress = "https://payments.example.com/"
	system_setting.ServerAddress = "https://console.example.com"

	gateway, form, err := requestAlipayPagePay("recharge-order", "9.99")
	require.NoError(t, err)
	gatewayURL, err := url.Parse(gateway)
	require.NoError(t, err)
	require.Equal(t, "https", gatewayURL.Scheme)
	require.Equal(t, "openapi-sandbox.dl.alipaydev.com", gatewayURL.Host)
	require.Equal(t, "/gateway.do", gatewayURL.Path)
	query := gatewayURL.Query()
	require.Equal(t, "https://payments.example.com/api/alipay/notify", query.Get("notify_url"))
	require.Equal(t, "https://console.example.com/wallet?payment_order=recharge-order", query.Get("return_url"))
	require.Equal(t, "alipay.trade.page.pay", query.Get("method"))
	require.Equal(t, "utf-8", query.Get("charset"))
	require.False(t, query.Has("biz_content"))
	var businessParams map[string]string
	require.NoError(t, common.Unmarshal([]byte(form["biz_content"]), &businessParams))
	require.Equal(t, "recharge-order", businessParams["out_trade_no"])
	require.Equal(t, "9.99", businessParams["total_amount"])

	signature, err := base64.StdEncoding.DecodeString(query.Get("sign"))
	require.NoError(t, err)
	query.Del("sign")
	signedParams := map[string]string{"biz_content": form["biz_content"]}
	for key := range query {
		signedParams[key] = query.Get(key)
	}
	digest := alipaySigningDigest(signedParams)
	require.NoError(t, rsa.VerifyPKCS1v15(&key.PublicKey, crypto.SHA256, digest[:], signature))
}

func TestVerifyAlipayNotificationRejectsChangedAmount(t *testing.T) {
	platformKey, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	publicKey, err := x509.MarshalPKIXPublicKey(&platformKey.PublicKey)
	require.NoError(t, err)
	t.Setenv("ALIPAY_PUBLIC_KEY", base64.StdEncoding.EncodeToString(publicKey))

	digest := sha256.Sum256([]byte("app_id=test-app&out_trade_no=test-order&total_amount=9.99&trade_status=TRADE_SUCCESS"))
	signature, err := rsa.SignPKCS1v15(nil, platformKey, crypto.SHA256, digest[:])
	require.NoError(t, err)
	params := map[string]string{
		"trade_status": "TRADE_SUCCESS",
		"total_amount": "9.99",
		"out_trade_no": "test-order",
		"app_id":       "test-app",
		"sign_type":    "RSA2",
		"sign":         base64.StdEncoding.EncodeToString(signature),
	}
	require.True(t, verifyAlipayNotification(params))
	params["total_amount"] = "0.01"
	require.False(t, verifyAlipayNotification(params))
}
