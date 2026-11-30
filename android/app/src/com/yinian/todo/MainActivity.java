package com.yinian.todo;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;

/**
 * 一念 · 手机端壳。
 *
 * 设计取舍：APK 不内置网页副本，而是用 WebView 加载线上地址。
 * 这样 PC 端改一次、手机端立刻就是新版，不用为了改文案重新打包发版；
 * 数据本来就存在云数据库里，两端登录同一账号即同步。
 */
public class MainActivity extends Activity {

    /** 线上地址必须带 sharecode，否则站点不认。 */
    private static final String APP_URL =
            "https://quick-todo-61004.app.workbuddy.host/?sharecode=ADQEQXE5LT";

    /** 追加到 UA 末尾，网页据此识别"我在 APP 里"（隐藏唤起桌面小窗的按钮等）。 */
    private static final String UA_SUFFIX = " YinianApp/1.0";

    private static final int BG = 0xFF0F1117;

    private WebView webView;
    private ProgressBar spinner;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);

        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);        // 登录态、待办缓存都在 localStorage，必须开
        s.setDatabaseEnabled(true);
        s.setUseWideViewPort(true);          // 网页有 viewport meta，按设备宽度排版
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);             // 禁掉双指缩放，避免误操作把页面放大
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);   // 跟网页端一致：不强缓存，改了立刻生效
        s.setUserAgentString(s.getUserAgentString() + UA_SUFFIX);

        spinner = new ProgressBar(this);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(90, 90);
        lp.gravity = Gravity.CENTER;
        spinner.setLayoutParams(lp);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                spinner.setVisibility(View.GONE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (request.isForMainFrame()) {
                    showOffline();
                }
            }
        });

        root.addView(webView);
        root.addView(spinner);
        setContentView(root);

        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_URL);
        }
    }

    /**
     * 站内链接留在 WebView 里，站外链接丢给系统浏览器（登录第三方、看文档用得上）。
     * yinian://retry 是离线页里的"重新加载"按钮。
     */
    private boolean handleUrl(String url) {
        if (url == null) return false;

        if (url.startsWith("yinian://retry")) {
            spinner.setVisibility(View.VISIBLE);
            webView.loadUrl(APP_URL);
            return true;
        }

        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        if (scheme == null) return false;

        if (scheme.equals("http") || scheme.equals("https")) {
            String host = uri.getHost();
            if (host != null && (host.endsWith("workbuddy.host") || host.endsWith("workbuddy.cn"))) {
                return false;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
            }
            return true;
        }

        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
        }
        return true;
    }

    /** 断网/服务异常时的兜底页：说明数据在云端不会丢，给一个重试入口。 */
    private void showOffline() {
        spinner.setVisibility(View.GONE);
        String html = "<!doctype html><html><head><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1,viewport-fit=cover'>"
                + "<style>"
                + "html,body{margin:0;height:100%;background:#0f1117}"
                + "body{display:flex;flex-direction:column;align-items:center;justify-content:center;"
                + "padding:32px;box-sizing:border-box;text-align:center;color:#e6e9f2;"
                + "font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif}"
                + "h2{font-size:17px;font-weight:600;margin:0 0 10px}"
                + "p{color:#8b93a7;font-size:13px;line-height:1.75;margin:0 0 24px}"
                + "a{display:inline-block;padding:11px 28px;border-radius:999px;color:#fff;"
                + "text-decoration:none;font-size:14px;font-weight:600;"
                + "background:linear-gradient(135deg,#6c8cff,#8b5cf6)}"
                + "</style></head><body>"
                + "<h2>连不上服务器</h2>"
                + "<p>检查一下网络，或者稍后再试。<br>你的待办存在云端，不会丢。</p>"
                + "<a href='yinian://retry'>重新加载</a>"
                + "</body></html>";
        webView.loadDataWithBaseURL("https://yinian.local/", html, "text/html", "utf-8", null);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
