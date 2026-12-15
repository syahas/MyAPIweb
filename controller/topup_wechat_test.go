package controller

import (
	"bytes"
	"crypto"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/require"
)

type wechatTestTransport func(*http.Request) (*http.Response, error)

func (f wechatTestTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestWechatPayNative(t *testing.T) {
	dir := t.TempDir()
	wx := wechatMerchant{appID: "wxapp", mchID: "merchant", serial: "123", privatePath: filepath.Join(dir, "merchant.pem"), publicID: "PUB_KEY_ID_123", publicPath: filepath.Join(dir, "public.pem"), apiKey: strings.Repeat("a", 32)}
	merchant, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	platform, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	priv, err := x509.MarshalPKCS8PrivateKey(merchant)
	require.NoError(t, err)
	pub, err := x509.MarshalPKIXPublicKey(&platform.PublicKey)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(wx.privatePath, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: priv}), 0600))
	require.NoError(t, os.WriteFile(wx.publicPath, pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pub}), 0600))
	signedHeaders := func(body []byte, now time.Time) http.Header {
		ts := strconv.FormatInt(now.Unix(), 10)
		digest := sha256.Sum256([]byte(ts + "\nnonce\n" + string(body) + "\n"))
		signature, err := rsa.SignPKCS1v15(nil, platform, crypto.SHA256, digest[:])
		require.NoError(t, err)
		h := http.Header{}
		h.Set("Wechatpay-Serial", wx.publicID)
		h.Set("Wechatpay-Timestamp", ts)
		h.Set("Wechatpay-Nonce", "nonce")
		h.Set("Wechatpay-Signature", base64.StdEncoding.EncodeToString(signature))
		return h
	}
	original := operation_setting.CustomCallbackAddress
	t.Cleanup(func() { operation_setting.CustomCallbackAddress = original })
	operation_setting.CustomCallbackAddress = "https://merchant.example.com"
	client := &http.Client{Transport: wechatTestTransport(func(req *http.Request) (*http.Response, error) {
		require.Equal(t, "POST", req.Method)
		require.Equal(t, "https://api.mch.weixin.qq.com/v3/pay/transactions/native", req.URL.String())
		require.Contains(t, req.Header.Get("Authorization"), "WECHATPAY2-SHA256-RSA2048")
		var payload map[string]any
		require.NoError(t, common.DecodeJson(req.Body, &payload))
		require.Equal(t, "https://merchant.example.com/api/wechatpay/notify", payload["notify_url"])
		require.Equal(t, "WXorder", payload["out_trade_no"])
		require.Equal(t, map[string]any{"currency": "CNY", "total": float64(999)}, payload["amount"])
		body := []byte(`{"code_url":"weixin://wxpay/bizpayurl?pr=test"}`)
		return &http.Response{StatusCode: 200, Header: signedHeaders(body, time.Now()), Body: io.NopCloser(bytes.NewReader(body))}, nil
	})}
	data, err := wx.prepay(t.Context(), "WXorder", "9.99", client)
	require.NoError(t, err)
	require.Equal(t, "weixin://wxpay/bizpayurl?pr=test", data["code_url"])
	block, err := aes.NewCipher([]byte(wx.apiKey))
	require.NoError(t, err)
	gcm, err := cipher.NewGCM(block)
	require.NoError(t, err)
	nonce := "123456789012"
	plaintext := []byte(`{"appid":"wxapp","mchid":"merchant","transaction_id":"123","out_trade_no":"WXorder","trade_type":"NATIVE","trade_state":"SUCCESS","amount":{"total":999,"currency":"CNY"}}`)
	ciphertext := gcm.Seal(nil, []byte(nonce), plaintext, []byte("transaction"))
	body, err := common.Marshal(map[string]any{"event_type": "TRANSACTION.SUCCESS", "resource": map[string]string{"original_type": "transaction", "algorithm": "AEAD_AES_256_GCM", "nonce": nonce, "associated_data": "transaction", "ciphertext": base64.StdEncoding.EncodeToString(ciphertext)}})
	require.NoError(t, err)
	req := httptest.NewRequest("POST", "/api/wechatpay/notify", bytes.NewReader(body))
	req.Header = signedHeaders(body, time.Now())
	tx, err := wx.verifyPayment(req)
	require.NoError(t, err)
	require.Equal(t, int64(999), tx.Amount.Total)
	require.Equal(t, "WXorder", tx.TradeNo)
	wrong := wx
	wrong.mchID = "another"
	_, err = wrong.verifyPayment(req)
	require.Error(t, err)
	wrong = wx
	wrong.apiKey = strings.Repeat("b", 32)
	_, err = wrong.verifyPayment(req)
	require.Error(t, err)
	req.Header = signedHeaders(body, time.Now().Add(-10*time.Minute))
	_, err = wx.verifyPayment(req)
	require.Error(t, err)
	req.Header = signedHeaders(body, time.Now())
	req.Body = io.NopCloser(bytes.NewReader(append(body, ' ')))
	_, err = wx.verifyPayment(req)
	require.Error(t, err)
}
