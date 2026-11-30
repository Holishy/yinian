/* ============================================================
 * user.js —— 用户页（👤 账户设置）
 *
 * 三块内容：
 *   ① 当前账号邮箱
 *   ② 设置 / 修改密码（邮箱验证码重置，老账号第一次设密码也走这条）
 *   ③ AI 识别服务：填自己的 API Key（存 localStorage，只在本机）
 * 外加退出登录。
 * ============================================================ */

var userOverlayEl = document.getElementById("user-overlay");
var userEmailEl = document.getElementById("user-email");
var userPwdIdleEl = document.getElementById("user-pwd-idle");
var userPwdFlowEl = document.getElementById("user-pwd-flow");
var userPwdCodeEl = document.getElementById("user-pwd-code");
var userPwdNewEl = document.getElementById("user-pwd-new");
var userPwdStatusEl = document.getElementById("user-pwd-status");
var userAiUrlEl = document.getElementById("user-ai-url");
var userAiModelEl = document.getElementById("user-ai-model");
var userAiKeyEl = document.getElementById("user-ai-key");
var userAiStatusEl = document.getElementById("user-ai-status");

var currentUserEmail = "";   // 从 getUser 拿到的邮箱，改密码发码要用
var userPwdFlowObj = null;   // 当前等待提交的重置流程

function userStatus(el, msg, type) {
  if (!msg) {
    el.textContent = "";
    el.className = "auth-status hidden";
    return;
  }
  el.textContent = msg;
  el.className = "auth-status" + (type ? " " + type : "");
}

// —— 打开 / 关闭 ——
async function openUserPage() {
  userOverlayEl.classList.remove("hidden");

  userStatus(userPwdStatusEl, "", "");
  userStatus(userAiStatusEl, "", "");
  userPwdFlowObj = null;
  userPwdIdleEl.classList.remove("hidden");
  userPwdFlowEl.classList.add("hidden");
  userPwdCodeEl.value = "";
  userPwdNewEl.value = "";

  // AI 配置回填：已配置就显示真实值；没配置就把默认值放进 placeholder，
  // 输入框留空——避免用户以为"只要改 key"，结果把 key 打到内置的服务地址上
  fillAiForm(getActiveAI());

  // 当前账号邮箱
  userEmailEl.textContent = "读取中…";
  try {
    var res = await getCloud().auth.getUser();
    var u = res && res.data;
    currentUserEmail = (u && (u.email || u.username || u.phone)) || "";
    userEmailEl.textContent = currentUserEmail || "（这个账号没绑定邮箱）";
  } catch (e) {
    userEmailEl.textContent = "（读取失败，检查网络）";
  }
}

// 填 AI 表单：已配置就回填真实值（地址是归一化后的完整地址）；没配置就留空 + 给示例
function fillAiForm(conf) {
  if (conf.custom) {
    userAiUrlEl.value = conf.url;
    userAiModelEl.value = conf.model;
    userAiKeyEl.value = conf.key;
    userAiKeyEl.placeholder = "已在使用你自己的 Key";
  } else {
    userAiUrlEl.value = "";
    userAiModelEl.value = "";
    userAiKeyEl.value = "";
    userAiUrlEl.placeholder = "接口地址，如 https://api.deepseek.com/v1";
    userAiModelEl.placeholder = "模型名，如 deepseek-chat / glm-4";
    userAiKeyEl.placeholder = "API Key（必填，没有 AI 用不了）";
  }
}

function closeUserPage() {
  userOverlayEl.classList.add("hidden");
}

document.getElementById("user-btn").addEventListener("click", openUserPage);
document.getElementById("user-close").addEventListener("click", closeUserPage);
userOverlayEl.addEventListener("click", function (e) {
  if (e.target === userOverlayEl) closeUserPage();   // 点遮罩关闭
});

// —— 设置 / 修改密码：邮箱验证码 → 新密码 ——
document.getElementById("user-pwd-start").addEventListener("click", function () {
  if (!currentUserEmail) {
    userStatus(userPwdStatusEl, "读不到当前账号的邮箱，没法发验证码", "error");
    return;
  }
  userPwdIdleEl.classList.add("hidden");
  userPwdFlowEl.classList.remove("hidden");
  userStatus(userPwdStatusEl, "点「发送验证码」，验证码会发到 " + currentUserEmail, "");
});

document.getElementById("user-pwd-cancel").addEventListener("click", function () {
  userPwdFlowObj = null;
  userPwdCodeEl.value = "";
  userPwdNewEl.value = "";
  userPwdFlowEl.classList.add("hidden");
  userPwdIdleEl.classList.remove("hidden");
  userStatus(userPwdStatusEl, "", "");
});

document.getElementById("user-pwd-send").addEventListener("click", async function () {
  var btn = this;
  if (!currentUserEmail) return;
  btn.disabled = true;
  userStatus(userPwdStatusEl, "验证码发送中…", "");
  try {
    var r = await getCloud().auth.resetPasswordForEmail(currentUserEmail);
    if (r.error) {
      userStatus(userPwdStatusEl, "发送失败：" + (r.error.message || "未知错误"), "error");
      return;
    }
    userPwdFlowObj = r.data;
    userStatus(userPwdStatusEl, "验证码已发送，去邮箱查收", "");
  } catch (err) {
    userStatus(userPwdStatusEl, "网络异常：" + (err.message || "请求失败"), "error");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("user-pwd-commit").addEventListener("click", async function () {
  var btn = this;
  if (!userPwdFlowObj) { userStatus(userPwdStatusEl, "请先点「发送验证码」", "error"); return; }

  var code = userPwdCodeEl.value.trim();
  var newPwd = userPwdNewEl.value;
  if (!code) { userStatus(userPwdStatusEl, "请输入邮箱里收到的验证码", "error"); return; }
  if (newPwd.length < 8) { userStatus(userPwdStatusEl, "新密码至少 8 位", "error"); return; }

  btn.disabled = true;
  userStatus(userPwdStatusEl, "修改中…", "");

  try {
    // updateUser 内部：验码 → 写新密码 → 用新密码重新登录（会话被刷新，仍是同一账号）
    var done = await userPwdFlowObj.updateUser({ nonce: code, password: newPwd });
    if (done.error) {
      userStatus(userPwdStatusEl, "修改失败：" + (done.error.message || "验证码不对或密码太弱"), "error");
      return;
    }
    userPwdFlowObj = null;
    userPwdCodeEl.value = "";
    userPwdNewEl.value = "";
    userPwdFlowEl.classList.add("hidden");
    userPwdIdleEl.classList.remove("hidden");
    userStatus(userPwdStatusEl, "密码已更新，以后用新密码登录", "");
  } catch (err) {
    userStatus(userPwdStatusEl, "网络异常：" + (err.message || "请求失败"), "error");
  } finally {
    btn.disabled = false;
  }
});

// —— AI 服务配置 ——
document.getElementById("user-ai-save").addEventListener("click", async function () {
  var btn = this;
  var url = userAiUrlEl.value.trim();
  var model = userAiModelEl.value.trim();
  var key = userAiKeyEl.value.trim();

  if (!key) {
    userStatus(userAiStatusEl, "API Key 必填 —— 没配 Key 的话 AI 识别用不了", "error");
    return;
  }
  if (url && url.indexOf("http") !== 0) {
    userStatus(userAiStatusEl, "接口地址要以 http(s):// 开头（如 https://api.deepseek.com/v1）", "error");
    return;
  }

  // 地址留空 = 用默认接口（换成同一个服务的另一个 Key 时省事）
  url = normalizeAIUrl(url || AI_CONFIG.API_URL);
  model = model || AI_CONFIG.MODEL;

  saveUserAI({ url: url, model: model, key: key });
  fillAiForm(getActiveAI());   // 回填归一化后的真实地址，让用户看到实际请求的 URL

  btn.disabled = true;
  userStatus(userAiStatusEl, "已保存，正在测试连通性…", "");

  var r = await aiTestKey({ url: url, model: model, key: key });
  btn.disabled = false;

  userStatus(userAiStatusEl, r.ok
    ? "已保存并测试通过 —— 之后的 AI 识别都走你的 Key（额度从你的账户扣）"
    : "已保存，但测试没通过：" + r.message + "。改好后再点一次保存",
    r.ok ? "" : "error");

  refreshAiHint();
});

document.getElementById("user-ai-clear").addEventListener("click", function () {
  clearUserAI();
  fillAiForm(getActiveAI());
  userStatus(userAiStatusEl, "已清除本机的 Key —— 现在 AI 识别不可用，重新填一次即可", "");
  refreshAiHint();
});

// —— 未配置 AI Key 时，主页顶部挂一条提示 ——
function refreshAiHint() {
  var hint = document.getElementById("ai-key-hint");
  if (!hint) return;
  hint.classList.toggle("hidden", getActiveAI().ready);
}

document.getElementById("ai-key-hint-btn").addEventListener("click", openUserPage);

// —— 退出登录 ——
document.getElementById("user-logout").addEventListener("click", async function () {
  var btn = this;
  btn.disabled = true;
  try {
    await getCloud().auth.signOut();
  } catch (e) { /* 就算请求失败也把本地会话当清掉了，直接回登录层 */ }
  btn.disabled = false;
  closeUserPage();
  if (typeof setAuthMode === "function") setAuthMode("password");
  showAuth();
});

// 首屏：没配 AI Key 就把提示条露出来
refreshAiHint();
