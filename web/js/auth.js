/* ============================================================
 * auth.js —— 登录层（仅云端模式使用）
 *
 * 三种模式，同一个卡片切换：
 *   password  邮箱 + 密码登录（默认）
 *   otp       邮箱验证码：老账号直接登，新邮箱自动注册并当场设密码
 *   reset     忘记密码 / 改密码：邮箱验证码 → 新密码 → 自动登录
 *
 * 底层 API（已核对 SDK 0.1.4-dev 源码）：
 *   sendOtp({email})                     → { verificationId, isExistingUser }
 *   verifyOtp({..., password})           → 新用户走 signUp(password)，老用户纯登录
 *   signInWithPassword({email, password})→ 密码登录
 *   resetPasswordForEmail(email)         → { updateUser({nonce, password}) }
 * ============================================================ */

var overlayEl = document.getElementById("auth-overlay");
var emailEl = document.getElementById("auth-email");
var passwordEl = document.getElementById("auth-password");
var codeEl = document.getElementById("auth-code");
var codeRowEl = document.getElementById("auth-code-row");
var newPwdEl = document.getElementById("auth-newpwd");
var sendCodeBtn = document.getElementById("send-code-btn");
var authLoginBtn = document.getElementById("auth-login-btn");
var authStatusEl = document.getElementById("auth-status");
var authTabsEl = document.getElementById("auth-tabs");
var authTitleEl = document.getElementById("auth-title");
var authHintEl = document.getElementById("auth-hint");
var forgotBtn = document.getElementById("auth-forgot-btn");
var authBackBtn = document.getElementById("auth-back-btn");

var authMode = "password";   // password | otp | reset
var pendingOtp = null;       // { email, verificationId, isExistingUser }
var resetFlow = null;        // resetPasswordForEmail 返回的 { updateUser }

function userBtn() { return document.getElementById("user-btn"); }

function showAuth() {
  overlayEl.classList.remove("hidden");
  var ub = userBtn();
  if (ub) ub.classList.add("hidden");
}

function hideAuth() {
  overlayEl.classList.add("hidden");
  var ub = userBtn();
  if (ub) ub.classList.remove("hidden");
  // 密码不留在 DOM 里
  if (passwordEl) passwordEl.value = "";
  if (newPwdEl) newPwdEl.value = "";
}

function authStatus(msg, type) {
  if (!msg) {
    authStatusEl.textContent = "";
    authStatusEl.className = "auth-status hidden";
    return;
  }
  authStatusEl.textContent = msg;
  authStatusEl.className = "auth-status" + (type ? " " + type : "");
}

// —— 模式切换：只管显隐和文案，状态机状态在下面各流程里 ——
function setAuthMode(mode) {
  authMode = mode;
  authStatus("", "");

  var isPwd = mode === "password";
  var isReset = mode === "reset";

  authTabsEl.classList.toggle("hidden", isReset);

  // tab 高亮
  Array.prototype.forEach.call(authTabsEl.children, function (b) {
    b.classList.toggle("active", b.getAttribute("data-mode") === mode);
  });

  passwordEl.classList.toggle("hidden", !isPwd);
  codeRowEl.classList.toggle("hidden", isPwd);
  newPwdEl.classList.toggle("hidden", mode === "password");
  forgotBtn.classList.toggle("hidden", !isPwd);
  authBackBtn.classList.toggle("hidden", !isReset);

  // 重置模式锁住邮箱（验证码是发给这个地址的）；其它模式可改
  emailEl.readOnly = isReset;

  if (isPwd) {
    authTitleEl.textContent = "登录 · 一念";
    authHintEl.textContent = "登录后，你的待办在所有设备间同步";
    authLoginBtn.textContent = "登录";
  } else if (isReset) {
    authTitleEl.textContent = "重置密码";
    authHintEl.textContent = "验证码会发到你的邮箱，填码 + 新密码即可（不用记旧密码）";
    authLoginBtn.textContent = "重置密码并登录";
    // 重置流程是新的，旧发码状态作废
    resetFlow = null;
    codeEl.value = "";
  } else {
    authTitleEl.textContent = "验证码登录 · 一念";
    authHintEl.textContent = "没设过密码？用验证码进来，新邮箱会自动注册并让你设密码";
    authLoginBtn.textContent = "登录 / 注册";
    pendingOtp = null;
    codeEl.value = "";
    newPwdEl.classList.add("hidden");
  }
}

authTabsEl.addEventListener("click", function (e) {
  var btn = e.target.closest(".auth-tab");
  if (!btn) return;
  var m = btn.getAttribute("data-mode");
  if (m && m !== authMode) setAuthMode(m);
});

forgotBtn.addEventListener("click", function () {
  var email = emailEl.value.trim();
  setAuthMode("reset");
  if (email) emailEl.value = email;
  authStatus("点「发送验证码」，重置链接会发到上面这个邮箱", "");
});

authBackBtn.addEventListener("click", function () { setAuthMode("password"); });

// —— 发送验证码：otp 走 sendOtp，reset 走 resetPasswordForEmail ——
sendCodeBtn.addEventListener("click", async function () {
  var email = emailEl.value.trim();
  if (!email || email.indexOf("@") === -1) {
    authStatus("请输入正确的邮箱", "error");
    return;
  }

  sendCodeBtn.disabled = true;

  try {
    if (authMode === "reset") {
      authStatus("验证码发送中…", "");
      var r = await getCloud().auth.resetPasswordForEmail(email);
      if (r.error) {
        authStatus("发送失败：" + (r.error.message || "未知错误"), "error");
        return;
      }
      resetFlow = r.data;
      authStatus("验证码已发到 " + email + "，填码和新密码即可", "");
      return;
    }

    authStatus("验证码发送中…", "");
    var sent = await getCloud().auth.sendOtp({ email: email });
    if (sent.error) {
      authStatus("发送失败：" + (sent.error.message || "未知错误"), "error");
      return;
    }

    pendingOtp = {
      email: email,
      verificationId: sent.data.verificationId,
      isExistingUser: sent.data.isExistingUser
    };

    if (sent.data.isExistingUser) {
      newPwdEl.classList.add("hidden");
      authStatus("验证码已发送，去邮箱查收（没收到看一眼垃圾箱）", "");
    } else {
      // 新邮箱：当场设密码，以后就能用密码登录
      newPwdEl.classList.remove("hidden");
      authStatus("这个邮箱还没注册过 —— 填好验证码和密码，一次完成注册", "");
    }
  } catch (err) {
    authStatus("网络异常：" + (err.message || "请求失败，检查网络后重试"), "error");
  } finally {
    sendCodeBtn.disabled = false;
  }
});

// —— 主按钮：按模式分发 ——
authLoginBtn.addEventListener("click", async function () {
  if (authMode === "password") return doPasswordLogin();
  if (authMode === "otp") return doOtpLogin();
  return doResetPassword();
});

async function doPasswordLogin() {
  var email = emailEl.value.trim();
  var pwd = passwordEl.value;

  if (!email || email.indexOf("@") === -1) { authStatus("请输入正确的邮箱", "error"); return; }
  if (!pwd) { authStatus("请输入密码", "error"); return; }

  authLoginBtn.disabled = true;
  authStatus("登录中…", "");

  try {
    var res = await getCloud().auth.signInWithPassword({ email: email, password: pwd });
    if (res.error) {
      authStatus(
        "登录失败：" + (res.error.message || "邮箱或密码不对") +
        "。如果这个邮箱还没设过密码，切到「验证码登录」进去设置一次。", "error");
      return;
    }
    finishLogin();
  } catch (err) {
    authStatus("网络异常：" + (err.message || "请求失败，检查网络后重试"), "error");
  } finally {
    authLoginBtn.disabled = false;
  }
}

async function doOtpLogin() {
  if (!pendingOtp) { authStatus("请先点「发送验证码」", "error"); return; }

  var code = codeEl.value.trim();
  if (!code) { authStatus("请输入邮箱里收到的验证码", "error"); return; }

  var newPwd = "";
  if (!pendingOtp.isExistingUser) {
    newPwd = newPwdEl.value;
    if (newPwd.length < 8) { authStatus("这个邮箱是新账号，请设置至少 8 位的密码（以后用它登录）", "error"); return; }
  }

  authLoginBtn.disabled = true;
  authStatus("验证中…", "");

  try {
    var done = await getCloud().auth.verifyOtp({
      email: pendingOtp.email,
      verificationId: pendingOtp.verificationId,
      isExistingUser: pendingOtp.isExistingUser,
      token: code,
      password: newPwd || undefined
    });

    if (done.error) {
      authStatus("失败：" + (done.error.message || "验证码不对") +
        "（验证码错了可以重试，不用重新发送）", "error");
      return;
    }

    pendingOtp = null;
    finishLogin();
  } catch (err) {
    authStatus("网络异常：" + (err.message || "请求失败，检查网络后重试"), "error");
  } finally {
    authLoginBtn.disabled = false;
  }
}

async function doResetPassword() {
  if (!resetFlow) { authStatus("请先点「发送验证码」", "error"); return; }

  var code = codeEl.value.trim();
  var newPwd = newPwdEl.value;

  if (!code) { authStatus("请输入邮箱里收到的验证码", "error"); return; }
  if (newPwd.length < 8) { authStatus("新密码至少 8 位", "error"); return; }

  authLoginBtn.disabled = true;
  authStatus("重置中…", "");

  try {
    // updateUser 内部完成：校验验证码 → 写新密码 → 直接用新密码登录
    var done = await resetFlow.updateUser({ nonce: code, password: newPwd });
    if (done.error) {
      authStatus("重置失败：" + (done.error.message || "验证码不对或密码太弱"), "error");
      return;
    }
    resetFlow = null;
    finishLogin();
  } catch (err) {
    authStatus("网络异常：" + (err.message || "请求失败，检查网络后重试"), "error");
  } finally {
    authLoginBtn.disabled = false;
  }
}

function finishLogin() {
  hideAuth();
  setAuthMode("password");   // 下次退出登录回到密码模式
  render();                  // 登录成功，拉数据渲染
}

// 回车直接提交（邮箱/密码/验证码任一框）
[emailEl, passwordEl, codeEl, newPwdEl].forEach(function (el) {
  el.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); authLoginBtn.click(); }
  });
});
