/* ============================================================
 * app.js —— 界面逻辑
 * 启动分流、输入流程（新建/更新意图、地点+重要性确认、AI 追问卡）、
 * 日历（跨天/重复点亮）、列表渲染（日期筛选、分组折叠）、
 * 详情弹窗（AI 补充、手动编辑）
 * ============================================================ */

// —— 拿到页面上的元素 ——
var inputEl = document.getElementById("input");
var addBtn = document.getElementById("add-btn");
var statusEl = document.getElementById("status");
var listEl = document.getElementById("list");
var userBtnEl = document.getElementById("user-btn");
var confirmBarEl = document.getElementById("confirm-bar");
var calGridEl = document.getElementById("cal-grid");
var calTitleEl = document.getElementById("cal-title");
var clarifyCardEl = document.getElementById("clarify-card");
var clarifyQEl = document.getElementById("clarify-q");
var clarifyInputEl = document.getElementById("clarify-input");

// —— 全局状态 ——
var calState = { year: 0, month: 0, selected: null }; // selected: 选中的日期（Date）或 null（显示全部）
var confirmQueue = [];   // 等待确认的队列：{ task, phase: "location"|"priority" }
var clarifyQueue = [];   // AI 追问队列：时间/事项太模糊的任务，等用户回答
var allTasks = [];       // 当前任务缓存（日历上的点、列表都用它）
var lastSyncSig = "";    // 同步数据的"指纹"：跨端同步时拿它判断云端数据变没变

// 折叠状态：分组 key → true（记在 localStorage，刷新不丢）
var collapsed = {};
try { collapsed = JSON.parse(localStorage.getItem("suj_collapsed") || "{}"); } catch (e) {}

// AI 补丁允许写入的字段（防 AI 幻觉字段混进数据库）
var EDITABLE_FIELDS = ["title", "location", "start_time", "end_time", "all_day", "repeat", "priority", "category"];

// ============ 启动分流 ============

async function boot() {
  var now = new Date();
  calState.year = now.getFullYear();
  calState.month = now.getMonth();

  var loggedIn = DB_CONFIG.USE_LOCAL;
  if (!DB_CONFIG.USE_LOCAL) {
    // 云端模式：先看有没有登录会话，没有就显示登录层（auth.js 负责）
    // 整段包 try：SDK（jsdelivr CDN）没加载成功时 getCloud() 会直接抛，
    // 以前这会让整个 boot() reject，连带壳的小窗初始化一起死掉。
    try {
      var res = await getCloud().auth.getSession();
      if (res.error || !res.data) {
        // 会话在但刚才续期遇到网络抖动时 getSession 会返回空——
        // 强制再刷一次，成功就免验证码直接进（免登录的关键兑底）
        try {
          res = await getCloud().auth.refreshSession();
        } catch (e) { /* 刷不动就算了，走登录层 */ }
      }
      loggedIn = !(res.error || !res.data);
      if (loggedIn && userBtnEl) userBtnEl.classList.remove("hidden");
    } catch (e) {
      // 会话检查失败（SDK 未就绪 / 断网）→ 当未登录处理，但不能拖垮其他初始化
      if (window.console) console.error("会话检查失败", e);
      loggedIn = false;
    }
  }
  setShellAuthUI(loggedIn);   // 壳模式：按登录态切"请先在主窗口登录"提示 / 输入区
  startSync();   // 跨端同步 + 跨窗口登录态同步：未登录也要开轮询，小窗才探测得到"主窗口已登录"
  if (!loggedIn) {
    showAuth();
    return;
  }
  render();
}

// ============ 语音输入：浏览器用 Web Speech API（zh-CN）；壳里引导 Windows 系统听写（Win+H） ============
// 注意：Electron 不带浏览器的 SpeechRecognition（那是 Chrome/Edge 专属云服务），
// 壳里因此引导 Windows 原生听写：语音不出本机、零第三方依赖；
// 不支持的浏览器（Safari 等）也给明确提示，点击绝不静默无反应
var micBtn = document.getElementById("mic-btn");
var inShell = !!(window.app && window.app.isApp) || !!(window.sj && window.sj.isShell);
var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
if (micBtn) {
  if (inShell) {
    // 壳里：无应用内识别 → 切 Windows 听写（用户机 Win11，中文听写原生可用）
    micBtn.innerHTML = "🎙 Win+H 听写";
    micBtn.title = "桌面应用用 Windows 原生听写：点输入框后按 Win+H 说话";
    micBtn.addEventListener("click", function () {
      inputEl.focus();   // 听写出来的字会进输入框
      showStatus("桌面应用：输入框已就绪 → 按 Win+H 开始说话（Windows 中文听写），说完点「记下来」", "");
    });
  } else if (!SpeechRec) {
    // 不支持的浏览器（Safari / 老 Chrome）：按钮仍可点，给明确提示
    micBtn.title = "此浏览器不支持语音输入（请用 Chrome / Edge）";
    micBtn.addEventListener("click", function () {
      showStatus("此浏览器暂不支持语音输入，请用 Chrome / Edge 打开", "error");
    });
  } else {
    var rec = new SpeechRec();
    var speaking = false;      // 是否正在录音
    var recFinal = "";         // 本轮识别出的最终文本
    rec.lang = "zh-CN";
    rec.continuous = false;      // 一句话说完停顿即自动结束
    rec.interimResults = true;  // 边说边把词实时显示进输入框

    rec.onresult = function (e) {
      var interim = "", finalText = "";
      for (var i = 0; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      if (finalText) recFinal = finalText;
      inputEl.value = finalText || interim;   // 说话时的实时回显
    };

    rec.onend = function () {
      speaking = false;
      micBtn.classList.remove("recording");
      micBtn.title = "点一下说话 · 再点一下停止";
      var text = (recFinal || inputEl.value).trim();
      if (text) addFlow();   // 自动提交：说完即记，不用再按"记下来"
      else inputEl.value = "";
    };

    rec.onerror = function (e) {
      speaking = false;
      micBtn.classList.remove("recording");
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        showStatus("麦克风被拒绝：请在浏览器设置里允许使用麦克风，再试一次", "error");
      } else if (e.error === "no-speech") {
        showStatus("没听清，点 🎙 再说一次", "");
      }
      // 其它错误（network / aborted 等）：静默收掉，不刷屏
    };

    micBtn.addEventListener("click", function () {
      if (speaking) { rec.stop(); return; }    // 再点一下 = 停止录音
      if (addBtn.disabled) return;              // AI 解析中，不开第二路录音
      speaking = true;
      recFinal = "";
      inputEl.value = "";                       // 从零开始，说出的词干净回显
      micBtn.classList.add("recording");
      micBtn.title = "正在录音… 再点一下停止";
      try { rec.start(); } catch (err) {}
    });
  }
}

// ============ 输入流程：一句话 → AI → 入库 → 重要性确认 → 重新渲染 ============

addBtn.addEventListener("click", addFlow);
inputEl.addEventListener("keydown", function (e) {
  // Ctrl+Enter 或 Cmd+Enter 提交（纯 Enter 允许换行，因为一句话可能挺长）
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") addFlow();
});

async function addFlow() {
  var text = inputEl.value.trim();
  if (!text) return;
  // 记下提交瞬间的内容：AI 解析要 1-3 秒，这期间用户可能接着往下打，
  // 那批字不属于这一条，绝不能在解析结束时一起清掉（以前就是这么“跳没了”的）
  var submitted = text;

  // 用户开始新的输入 = 不想再回答之前的确认/追问，一律当作跳过
  // （AI 的判断已经入库，跳过无损；之后在详情里随时能改）
  if (confirmQueue.length > 0 || clarifyQueue.length > 0) {
    confirmQueue = [];
    clarifyQueue = [];
    renderConfirm();   // 顺便把可能还挂着的更新确认条也收掉
    renderClarify();
  }

  addBtn.disabled = true;
  showStatus("AI 解析中…", "");

  try {
    var result = await aiParse(text);
    var intent = result.intent || "create";

    // 更新意图：找旧任务 → 确认 → 套用改动
    if (intent === "update") {
      await handleUpdateIntent(result, text);
      // 只清掉“还是那一句”的情况；用户中途改了内容就留着，免得吞掉他新打的字
      if (inputEl.value.trim() === submitted) inputEl.value = "";
      return;
    }

    if (!result.tasks || result.tasks.length === 0) {
      showStatus("没解析出待办，换个说法试试？", "error");
      return;
    }

    // 逐条入库，并加入"确认"队列（先问 AI 猜的地点、再问重要性）
    var saved = [];
    for (var i = 0; i < result.tasks.length; i++) {
      var t = result.tasks[i];
      var task = await db.saveTask({
        title: t.title,
        raw_input: text,
        location: t.location,
        start_time: t.start_time,
        end_time: t.end_time,
        all_day: t.all_day,
        repeat: t.repeat,
        priority: t.priority,
        category: t.category
      });
      task._loc_conf = t.location_confidence;                 // 地点把握度只在确认流程用，不入库
      task._pri_source = t.priority_source;                   // 重要性来源（user/ai），备用
      task._pri_conf = t.priority_confidence || "certain";    // 优先级把握度：只有 uncertain 才问，其余直接用 AI 判断（没标默认 certain）
      saved.push(task);
      confirmQueue.push({ task: task, phase: "start" });

      // 太模糊的任务进追问队列，追问卡会显示 AI 的问题
      if (t.need_clarify) {
        task._clarify_q = t.clarify_question;
        clarifyQueue.push(task);
      }
    }

    showStatus("已记录 " + saved.length + " 条待办", "");
    if (inputEl.value.trim() === submitted) inputEl.value = "";
    render();
  } catch (err) {
    var m = err.message || "未知错误";
    // "还没配 AI Key"这类引导性消息本身就是完整句子，再套"出错了："反而绕
    showStatus(/^AI 服务还没配置/.test(m) ? m : "出错了：" + m, "error");
  } finally {
    addBtn.disabled = false;
  }
}

function showStatus(msg, type) {
  statusEl.textContent = msg;
  statusEl.className = "status" + (type ? " " + type : "");
}

// ============ 确认条（升级版：先问 AI 猜的地点，再问重要性） ============
// AI 先给判断，最终由用户拍板。不想理它也没关系——跳过就保留 AI 的判断

function renderConfirm() {
  // 先消化掉不需要问的条目：用户明确说过等级的不问重要性，
  // 地点是明确说出的不问地点——两个都不用问的直接过（保留 AI 判断）
  while (confirmQueue.length > 0) {
    var head = confirmQueue[0];
    if (head.phase === "start") {
      head.phase = (head.task.location && head.task._loc_conf === "guessed") ? "location" : "priority";
    }
    var askLocation = head.phase === "location";
    var askPriority = head.phase === "priority" && head.task._pri_conf === "uncertain";   // 只有 AI 明确拿不准才问；certain/没标 一律采用 AI 判断
    if (askLocation || askPriority) break;
    confirmQueue.shift();
  }

  if (confirmQueue.length === 0) {
    confirmBarEl.classList.add("hidden");
    confirmBarEl.innerHTML = "";
    return;
  }

  var item = confirmQueue[0];

  confirmBarEl.innerHTML = "";
  confirmBarEl.classList.remove("hidden");

  if (item.phase === "location") {
    var q = document.createElement("span");
    q.className = "confirm-q";
    q.textContent = "「" + item.task.title + "」的地点是「" + item.task.location + "」吗？（AI 猜的）";
    confirmBarEl.appendChild(q);

    var okBtn = document.createElement("button");
    okBtn.className = "confirm-btn medium";
    okBtn.textContent = "对的";
    okBtn.addEventListener("click", function () {
      item.phase = "priority";
      renderConfirm();
    });
    confirmBarEl.appendChild(okBtn);

    var noBtn = document.createElement("button");
    noBtn.className = "confirm-btn low";
    noBtn.textContent = "不对，我改";
    noBtn.addEventListener("click", function () { renderLocationEdit(item); });
    confirmBarEl.appendChild(noBtn);

    confirmBarEl.appendChild(mkSkip());
    return;
  }

  // 第二问：重要性
  var q2 = document.createElement("span");
  q2.className = "confirm-q";
  q2.textContent = "「" + item.task.title + "」重要吗？";
  confirmBarEl.appendChild(q2);

  var options = [["high", "重要"], ["medium", "一般"], ["low", "不急"]];
  options.forEach(function (op) {
    var b = document.createElement("button");
    b.className = "confirm-btn " + op[0];
    b.textContent = op[1];
    b.addEventListener("click", function () { answerPriority(op[0]); });
    confirmBarEl.appendChild(b);
  });

  confirmBarEl.appendChild(mkSkip());
}

function mkSkip() {
  var skip = document.createElement("button");
  skip.className = "confirm-skip";
  skip.textContent = "跳过";
  skip.title = "保留 AI 的判断，稍后在详情里改";
  skip.addEventListener("click", function () {
    confirmQueue.shift();
    renderConfirm();
  });
  return skip;
}

// 地点改错：确认条内联一个输入框，改完继续问重要性
function renderLocationEdit(item) {
  confirmBarEl.innerHTML = "";

  var input = document.createElement("input");
  input.type = "text";
  input.className = "confirm-input";
  input.value = item.task.location || "";
  input.placeholder = "正确的地点（留空 = 不要地点）";
  confirmBarEl.appendChild(input);

  var save = document.createElement("button");
  save.className = "confirm-btn medium";
  save.textContent = "保存";
  save.addEventListener("click", async function () {
    var val = input.value.trim();
    try {
      await db.updateTask(item.task.id, { location: val || null });
      item.task.location = val || null;
    } catch (err) {
      showStatus(err.message, "error");
    }
    item.phase = "priority";
    render();
  });
  confirmBarEl.appendChild(save);
  input.focus();
}

async function answerPriority(pri) {
  var item = confirmQueue.shift();
  try {
    await db.updateTask(item.task.id, { priority: pri });
  } catch (err) {
    showStatus(err.message, "error");
  }
  render();
}

// ============ AI 追问卡 ============
// 时间/事项太模糊的任务，AI 在这里问、用户在这里答；
// 回答会走 aiRefine 直接更新那条任务

function renderClarify() {
  if (clarifyQueue.length === 0) {
    clarifyCardEl.classList.add("hidden");
    return;
  }
  var task = clarifyQueue[0];
  clarifyQEl.textContent = "🤔 「" + task.title + "」" + (task._clarify_q || "这件事能再补充点信息吗？");
  clarifyInputEl.value = "";
  clarifyCardEl.classList.remove("hidden");
}

async function answerClarify() {
  var text = clarifyInputEl.value.trim();
  if (!text) return;
  var task = clarifyQueue[0];
  clarifyCardEl.classList.add("hidden");
  showStatus("AI 正在根据你的回答更新…", "");
  try {
    var ok = await applyRefine(task, text);
    if (ok) {
      clarifyQueue.shift();
      showStatus("已更新「" + task.title + "」", "");
    }
  } catch (err) {
    showStatus("出错了：" + err.message, "error");
    clarifyCardEl.classList.remove("hidden");
  }
  render();
}

document.getElementById("clarify-answer-btn").addEventListener("click", answerClarify);
clarifyInputEl.addEventListener("keydown", function (e) {
  if (e.key === "Enter") answerClarify();
});
document.getElementById("clarify-skip-btn").addEventListener("click", function () {
  clarifyQueue.shift();
  renderClarify();
});

// 把 AI 返回的补丁清洗成安全字段，并把用户的话追加进原话记录
// 详情弹窗的"AI 补充"和追问卡的"回答"共用
async function applyRefine(task, userText) {
  var patch = await aiRefine(task, userText);
  var clean = {};
  EDITABLE_FIELDS.forEach(function (k) {
    if (patch && k in patch) clean[k] = patch[k];
  });
  if (Object.keys(clean).length === 0) {
    showStatus("AI 没听懂这句补充，换个说法试试？", "error");
    return false;
  }
  clean.raw_input = (task.raw_input ? task.raw_input + " ＋ " : "") + userText;
  await db.updateTask(task.id, clean);
  return true;
}

// ============ 数据规范化 ============
// 兼容旧数据：老版本只有 due_time 没有新字段，这里统一成新结构

function normTask(t) {
  var rep = t.repeat;
  if (typeof rep === "string") {
    try { rep = JSON.parse(rep); } catch (e) { rep = null; }
  }
  return {
    id: t.id,
    title: t.title,
    raw_input: t.raw_input,
    location: t.location || null,
    start_time: t.start_time || t.due_time || null,
    end_time: t.end_time || null,
    all_day: !!t.all_day,
    repeat: rep || null,
    priority: t.priority || "medium",
    category: t.category || "其他",
    status: t.status || "todo",
    created_at: t.created_at
  };
}

// ============ 总渲染 ============

async function render() {
  var tasks;
  try {
    tasks = await db.getTasks();
  } catch (err) {
    listEl.innerHTML = '<div class="empty">数据加载失败：' + err.message + "</div>";
    return;
  }
  allTasks = tasks.map(normTask);
  lastSyncSig = tasksSig(tasks);
  renderCalendar();
  renderList();
  renderConfirm();
  renderClarify();
  if (window.sj) renderShellToday();   // 壳模式：数据变了，刷新“最近临近待办”
}

// ============ 跨端实时同步（轮询） ============
// 小窗 / 网页 / 手机 是同一个账号的多个客户端：每端改动都写进云端，
// 别的端靠这里"自己发现"变化——每 5 秒拉一次 + 窗口重新聚焦时立刻拉一次。
// 只有数据"指纹"真的变了才重绘（不变不碰界面，不打扰正在输入/回答的用户）。
function tasksSig(tasks) {
  return tasks.map(function (t) {
    return [t.id, t.status, t.title, t.start_time, t.end_time, t.all_day, t.repeat, t.priority, t.category, t.location].join("|");
  }).sort().join("§");
}

var syncTimer = null;
function syncRefresh() {
  if (DB_CONFIG.USE_LOCAL || !syncTimer) return;   // 本地模式没云端可同步；timer 未启动时也直接跳过
  checkAuthSync();   // 未登录时先探登录态（异步，不阻塞本轮）
  if (!overlayEl.classList.contains("hidden")) return;   // 还没登录，这轮不拉任务
  db.getTasks().then(function (tasks) {
    var sig = tasksSig(tasks);
    if (sig === lastSyncSig) return;   // 没变化，不重绘
    lastSyncSig = sig;
    allTasks = tasks.map(normTask);
    renderCalendar();
    renderList();
    renderConfirm();
    renderClarify();
    if (window.sj) renderShellToday();
  }).catch(function () { /* 网络抖动，等下一轮 */ });
}

// ============ 跨窗口登录态同步（exe 主窗口 ↔ 悬浮小窗） ============
// 两窗共用同一 Electron 默认会话加载同一 Origin → localStorage（含登录 token）共享：
// 主窗口登录成功后，小窗最多 5 秒内探到 token，自动收掉登录层开始拉数据——不用再登一次。
// 已登录时不探：避免网络抖动被误判成"被登出"，把正在用的窗口踢回登录层。
function checkAuthSync() {
  if (DB_CONFIG.USE_LOCAL) return;
  if (!overlayEl.classList.contains("hidden")) return;   // 已登录，没得探
  var cloud = getCloud();
  cloud.auth.getSession().then(function (res) {
    function succeed(r) { if (r && !r.error && r.data) applyLoginFromOtherWindow(); }
    if (res.error || !res.data) {
      return cloud.auth.refreshSession().then(succeed).catch(function () {});
    }
    succeed(res);
  }).catch(function () { /* 网络抖动，等下一轮 */ });
}

// 别的窗口已经登录 → 本窗口跟上：收登录层、切壳 UI、拉数据
function applyLoginFromOtherWindow() {
  hideAuth();
  setShellAuthUI(true);
  render();   // render() 自己会更新 lastSyncSig，下一轮同步不会重复拉
}

// 壳模式登录态外观：未登录时收掉面板输入区，亮"请先在主窗口登录"提示
function setShellAuthUI(loggedIn) {
  if (!window.sj) return;
  var hint = document.getElementById("shell-login-hint");
  var card = document.querySelector("#shell-panel .input-card");
  var full = document.getElementById("shell-today");
  if (hint) hint.classList.toggle("hidden", loggedIn);
  if (card) card.classList.toggle("shell-locked", !loggedIn);
  if (full) full.classList.toggle("hidden", !loggedIn);
  renderShellToday();
}

function startSync() {
  if (DB_CONFIG.USE_LOCAL || syncTimer) return;
  syncTimer = setInterval(syncRefresh, 5000);
  window.addEventListener("focus", syncRefresh);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) syncRefresh();   // 切回这个页面 / 点回小窗 → 立刻对齐
  });
}

// ============ 跨天与重复任务的展开 ============

// 任务覆盖的日期数组（跨天区间的每一天；重复规则另算）
function taskDays(task) {
  if (!task.start_time) return [];
  var s = startOfDay(new Date(task.start_time));
  var e = task.end_time ? startOfDay(new Date(task.end_time)) : s;
  var days = [];
  var d = new Date(s);
  while (d <= e && days.length < 60) {   // 60 天封顶，防脏数据死循环
    days.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return days;
}

function repeatMatches(task, date) {
  var r = task.repeat;
  if (!r) return false;
  if (r.daily) return true;
  if (r.weekly && r.weekly.indexOf(date.getDay()) !== -1) return true;
  return false;
}

// 某天是否有这条任务（跨天区间 or 重复规则；完成的重复任务不再点亮后续日期）
function occursOn(task, date) {
  if (taskDays(task).some(function (d) { return sameDay(d, date); })) return true;
  if (task.status === "done") return false;
  return repeatMatches(task, date);
}

// 重复任务的下一次出现（用于分组排序）；普通任务返回开始时间
function nextOccurrence(task) {
  if (!task.repeat) return task.start_time ? new Date(task.start_time) : null;
  var cands = [];
  if (task.start_time) {
    var s = new Date(task.start_time);
    if (startOfDay(s) >= startOfDay(new Date())) cands.push(s);
  }
  var d = startOfDay(new Date());
  for (var i = 0; i < 60; i++) {
    if (repeatMatches(task, d)) { cands.push(new Date(d)); break; }
    d.setDate(d.getDate() + 1);
  }
  if (cands.length === 0) return null;
  cands.sort(function (a, b) { return a - b; });
  return cands[0];
}

// ============ 日历 ============

var WEEK_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

function renderCalendar() {
  var y = calState.year, m = calState.month;
  calTitleEl.textContent = y + "年" + (m + 1) + "月";
  calGridEl.innerHTML = "";

  // 星期表头（周一开头）
  WEEK_LABELS.forEach(function (w) {
    var h = document.createElement("div");
    h.className = "cal-week";
    h.textContent = w;
    calGridEl.appendChild(h);
  });

  // 月初前的空格：getDay() 周日=0，转成周一开头的偏移
  var first = new Date(y, m, 1);
  var lead = (first.getDay() + 6) % 7;
  var daysInMonth = new Date(y, m + 1, 0).getDate();

  for (var i = 0; i < lead; i++) {
    var blank = document.createElement("div");
    blank.className = "cal-day blank";
    calGridEl.appendChild(blank);
  }

  var today = new Date();
  for (var d = 1; d <= daysInMonth; d++) {
    var date = new Date(y, m, d);
    var cell = document.createElement("div");
    cell.className = "cal-day";
    cell.textContent = d;

    if (sameDay(date, today)) cell.classList.add("today");
    if (calState.selected && sameDay(date, calState.selected)) cell.classList.add("selected");
    if (calHasTasks(date)) cell.classList.add("has-tasks");

    cell.addEventListener("click", (function (dd) {
      return function () { toggleDay(dd); };
    })(date));

    calGridEl.appendChild(cell);
  }
}

function calHasTasks(date) {
  return allTasks.some(function (t) {
    return occursOn(t, date);
  });
}

// 点击日期：选中显示当天任务；再点一次取消，回到全部
function toggleDay(date) {
  if (calState.selected && sameDay(calState.selected, date)) {
    calState.selected = null;
  } else {
    calState.selected = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }
  renderList();
  renderCalendar();
}

document.getElementById("cal-prev").addEventListener("click", function () {
  calState.month--;
  if (calState.month < 0) { calState.month = 11; calState.year--; }
  renderCalendar();
});

document.getElementById("cal-next").addEventListener("click", function () {
  calState.month++;
  if (calState.month > 11) { calState.month = 0; calState.year++; }
  renderCalendar();
});

document.getElementById("cal-all").addEventListener("click", function () {
  calState.selected = null;
  renderList();
  renderCalendar();
});

// ============ 列表渲染 ============

// 全部视图的分组：今天 → 本周 → 以后 → 时间待定 → 已完成
var GROUPS = [
  { key: "today",   title: "今天" },
  { key: "week",    title: "本周" },
  { key: "later",   title: "以后" },
  { key: "someday", title: "时间待定" },
  { key: "done",    title: "已完成" }
];

function groupOf(task) {
  if (task.status === "done") return "done";
  if (task.repeat) {
    // 重复任务按"下一次出现"分组（勾完成 = 整个系列完成，简化处理）
    var next = nextOccurrence(task);
    if (!next) return "someday";
    var diff = Math.floor((startOfDay(next) - startOfDay(new Date())) / 86400000);
    if (diff <= 0) return "today";
    if (diff <= 7) return "week";
    return "later";
  }
  if (!task.start_time) return "someday";

  var dayDiff = Math.floor((startOfDay(new Date(task.start_time)) - startOfDay(new Date())) / 86400000);

  if (dayDiff <= 0) return "today";   // 今天或已过期，都归"今天"组（过期会标红）
  if (dayDiff <= 7) return "week";
  return "later";
}

function renderList() {
  listEl.innerHTML = "";

  if (calState.selected) {
    // 日期视图：只显示选中当天的任务（含跨天区间覆盖当天 + 重复规则命中当天）
    var sel = calState.selected;
    var items = allTasks.filter(function (t) {
      return occursOn(t, sel);
    });
    renderSection(dateTitle(sel) + " · " + items.length + " 条", items);
    return;
  }

  // 全部视图
  if (allTasks.length === 0) {
    listEl.innerHTML = '<div class="empty">还没有待办。想到什么，上面说一句。</div>';
    return;
  }

  GROUPS.forEach(function (g) {
    var items = allTasks.filter(function (t) { return groupOf(t) === g.key; });
    if (items.length === 0) return;
    renderSection(g.title + " · " + items.length, items);
  });
}

// 渲染一个分组：可折叠的组标题 + 排序后的任务
// 点击组标题收起/展开，状态记在 localStorage
function sectionKey(title) {
  return title.replace(/\s*·\s*\d+\s*条?$/, "");   // 去掉"· N 条"后缀做 key，数量变化不影响折叠记忆
}

// 组内排序用的时间戳（v4.5.2）
// 重复任务取"下一次实际发生"（occurrenceAt 会把原时分回填到那一天，避免拿零点比较）；
// 全天事件取当天 00:00；没有时间的返回 null，排到最后。
function taskSortTime(t) {
  if (t.repeat && t.status !== "done") {
    var at = occurrenceAt(t, nextOccurrence(t));
    if (at) return at.getTime();
  }
  if (!t.start_time) return null;
  var s = new Date(t.start_time);
  return (t.all_day ? startOfDay(s) : s).getTime();
}

function renderSection(title, items) {
  var key = sectionKey(title);
  var isCollapsed = !!collapsed[key];

  var section = document.createElement("div");
  section.className = "section" + (isCollapsed ? " collapsed" : "");

  var head = document.createElement("div");
  head.className = "group-title";

  var chev = document.createElement("span");
  chev.className = "chevron";
  chev.textContent = isCollapsed ? "▸" : "▾";
  head.appendChild(chev);

  var label = document.createElement("span");
  label.textContent = title;
  head.appendChild(label);

  head.addEventListener("click", function () {
    collapsed[key] = !collapsed[key];
    localStorage.setItem("suj_collapsed", JSON.stringify(collapsed));
    section.classList.toggle("collapsed");
    chev.textContent = collapsed[key] ? "▸" : "▾";
  });
  section.appendChild(head);

  var body = document.createElement("div");
  body.className = "section-body";

  // 排序：未完成在前；组内一律按"实际发生时刻"升序
  // v4.5.2：全天事件不再强行置顶（原来 `all_day ? -1 : 1` 会让周三的整天事项
  // 排到周一 08:00 前面）。现在全天按当天 00:00 参与比较——周一全天仍早于
  // 周一 08:00，但不会越过明天/后天的具体时段。
  var sorted = items.slice().sort(function (a, b) {
    if ((a.status === "done") !== (b.status === "done")) {
      return a.status === "done" ? 1 : -1;
    }
    var ka = taskSortTime(a);
    var kb = taskSortTime(b);
    if (ka === null && kb === null) return 0;
    if (ka === null) return 1;
    if (kb === null) return -1;
    return ka - kb;
  });

  sorted.forEach(function (t) { body.appendChild(taskNode(t)); });
  section.appendChild(body);
  listEl.appendChild(section);
}

// 生成一条待办的 DOM 节点（点击整行打开详情）
function taskNode(task) {
  var row = document.createElement("div");
  row.className = "task" + (task.status === "done" ? " done" : "");

  // 勾选框（点击不触发详情）
  var cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = task.status === "done";
  cb.addEventListener("click", function (e) { e.stopPropagation(); });
  cb.addEventListener("change", async function () {
    await db.updateTask(task.id, { status: cb.checked ? "done" : "todo" });
    render();
  });

  // 中间：标题 + 元信息（时间 → 地点 → 优先级 → 分类）
  var body = document.createElement("div");
  body.className = "task-body";

  var titleEl = document.createElement("div");
  titleEl.className = "task-title";
  titleEl.textContent = task.title;
  body.appendChild(titleEl);

  var meta = document.createElement("div");
  meta.className = "task-meta";

  var time = document.createElement("span");
  time.className = "due " + timeClass(task);
  time.textContent = formatTime(task);
  meta.appendChild(time);

  if (task.location) {
    var loc = document.createElement("span");
    loc.className = "loc";
    loc.textContent = "📍 " + task.location;
    meta.appendChild(loc);
  }

  var pri = document.createElement("span");
  pri.className = "pri " + (task.priority || "medium");
  pri.textContent = { high: "重要", medium: "一般", low: "不急" }[task.priority] || "一般";
  meta.appendChild(pri);

  var cat = document.createElement("span");
  cat.className = "cat";
  cat.textContent = task.category || "其他";
  meta.appendChild(cat);

  body.appendChild(meta);

  // 删除按钮（点击不触发详情）
  var del = document.createElement("button");
  del.className = "del";
  del.textContent = "✕";
  del.title = "删除";
  del.addEventListener("click", async function (e) {
    e.stopPropagation();
    try {
      await db.deleteTask(task.id);
      render();
    } catch (err) {
      showStatus(err.message, "error");
    }
  });

  // 点击整行 → 详情弹窗
  row.addEventListener("click", function () { openDetail(task); });

  row.appendChild(cb);
  row.appendChild(body);
  row.appendChild(del);
  return row;
}

// ============ 时间的显示 ============

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
         a.getMonth() === b.getMonth() &&
         a.getDate() === b.getDate();
}

// 日期标签（v4.5.2：一律带具体日期，方便和上方日历对上号）
// "今天 11-29" / "明天 11-30" / "后天 12-01" / "12-03 周四" / "已过期 11-27"
function dayLabel(d) {
  var now = new Date();
  var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var dayDiff = Math.floor((startOfDay(d) - todayStart) / 86400000);

  var md = String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  var week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];

  if (dayDiff < 0) return "已过期 " + md;
  if (dayDiff === 0) return "今天 " + md;
  if (dayDiff === 1) return "明天 " + md;
  if (dayDiff === 2) return "后天 " + md;
  return md + " " + week;
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function hhmm(d) {
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

// 日期视图的组标题："11月24日 · 周二"
function dateTitle(d) {
  var week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
  return (d.getMonth() + 1) + "月" + d.getDate() + "日 · " + week;
}

// 重复规则的文字："每周一三五" / "每天"
function repeatLabel(task) {
  var r = task.repeat;
  if (!r) return "";
  if (r.daily) return "每天";
  if (r.weekly && r.weekly.length) {
    var names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    var order = [1, 2, 3, 4, 5, 6, 0];   // 周一开头排序
    var parts = [];
    order.forEach(function (d) {
      if (r.weekly.indexOf(d) !== -1) parts.push(names[d]);
    });
    return "每" + parts.join("");
  }
  return "";
}

// 时间的完整显示："🔁 每周一三五 · 20:00" / "周六 – 周日 · 全天" / "明天 15:00–17:00" / "时间待定"
function formatTime(task) {
  if (task.repeat) {
    var rep = "🔁 " + repeatLabel(task);
    if (task.start_time && !task.all_day) rep += " · " + hhmm(new Date(task.start_time));
    return rep;
  }
  if (!task.start_time) return "时间待定";

  var s = new Date(task.start_time);
  var label = dayLabel(s);

  if (task.end_time) {
    var e = new Date(task.end_time);
    if (!sameDay(s, e)) {
      // 跨天：周六 – 周日 · 全天 / 周六 20:00 – 周日 18:00
      if (task.all_day) return label + " – " + dayLabel(e) + " · 全天";
      return label + " " + hhmm(s) + " – " + dayLabel(e) + " " + hhmm(e);
    }
  }

  if (task.all_day) return label + " · 全天";

  var base = label + " " + hhmm(s);
  if (task.end_time) {
    base += "–" + hhmm(new Date(task.end_time));
  }
  return base;
}

// 时间颜色：过期红、临近黄
function timeClass(task) {
  if (!task.start_time || task.status === "done") return "";
  var s = new Date(task.start_time);
  if (s < new Date()) return "overdue";
  if (groupOf(task) === "today") return "soon";
  return "";
}

// ============ 详情弹窗 ============

var detailOverlayEl = document.getElementById("detail-overlay");
var detailTitleEl = document.getElementById("detail-title");
var detailBodyEl = document.getElementById("detail-body");
var detailActionsEl = document.getElementById("detail-actions");
var currentDetail = null;

function openDetail(task) {
  currentDetail = task;
  detailTitleEl.textContent = task.title;
  detailBodyEl.innerHTML = "";
  detailActionsEl.innerHTML = "";

  // 信息区：时间 / 地点 / 优先级 / 分类
  var chips = document.createElement("div");
  chips.className = "detail-chips";

  var timeChip = document.createElement("span");
  timeChip.className = "due " + timeClass(task);
  timeChip.textContent = formatTime(task);
  chips.appendChild(timeChip);

  if (task.location) {
    var locChip = document.createElement("span");
    locChip.className = "loc";
    locChip.textContent = "📍 " + task.location;
    chips.appendChild(locChip);
  }

  var priChip = document.createElement("span");
  priChip.className = "pri " + task.priority;
  priChip.textContent = { high: "重要", medium: "一般", low: "不急" }[task.priority] || "一般";
  chips.appendChild(priChip);

  var catChip = document.createElement("span");
  catChip.className = "cat";
  catChip.textContent = task.category || "其他";
  chips.appendChild(catChip);

  detailBodyEl.appendChild(chips);

  // 原话
  if (task.raw_input) {
    var quote = document.createElement("div");
    quote.className = "quote";
    quote.textContent = "「" + task.raw_input + "」";
    detailBodyEl.appendChild(quote);
  }

  // 创建时间
  if (task.created_at) {
    var ct = document.createElement("div");
    ct.className = "detail-time";
    ct.textContent = "创建于 " + new Date(task.created_at).toLocaleString("zh-CN");
    detailBodyEl.appendChild(ct);
  }

  // AI 补充：一句话改这条待办（时间/地点/重要性/重复都行）
  var supp = document.createElement("div");
  supp.className = "detail-supplement";
  var suppInput = document.createElement("input");
  suppInput.type = "text";
  suppInput.placeholder = "补充一句，AI 帮你改：改到周五下午 / 地点在教四…";
  var suppBtn = document.createElement("button");
  suppBtn.className = "confirm-btn medium";
  suppBtn.textContent = "AI 补充";
  suppBtn.addEventListener("click", async function () {
    var suppText = suppInput.value.trim();
    if (!suppText) return;
    suppBtn.disabled = true;
    suppBtn.textContent = "解析中…";
    try {
      var ok = await applyRefine(task, suppText);
      if (ok) {
        var fresh = await refreshTask(task.id);
        closeDetail();
        if (fresh) openDetail(fresh);
        showStatus("已更新「" + task.title + "」", "");
        render();
      }
    } catch (err) {
      showStatus("出错了：" + err.message, "error");
    }
    suppBtn.disabled = false;
    suppBtn.textContent = "AI 补充";
  });
  supp.appendChild(suppInput);
  supp.appendChild(suppBtn);
  detailBodyEl.appendChild(supp);

  // 操作区：改重要性 / 手动编辑 / 完成状态 / 删除
  var priLabel = document.createElement("span");
  priLabel.className = "confirm-q";
  priLabel.textContent = "重要性：";
  detailActionsEl.appendChild(priLabel);

  [["high", "重要"], ["medium", "一般"], ["low", "不急"]].forEach(function (op) {
    var b = document.createElement("button");
    b.className = "confirm-btn " + op[0] + (task.priority === op[0] ? " active" : "");
    b.textContent = op[1];
    b.addEventListener("click", async function () {
      await db.updateTask(task.id, { priority: op[0] });
      currentDetail.priority = op[0];
      openDetail(currentDetail);   // 刷新弹窗里的高亮
      render();
    });
    detailActionsEl.appendChild(b);
  });

  var editBtn = document.createElement("button");
  editBtn.className = "detail-del";
  editBtn.textContent = "编辑";
  editBtn.addEventListener("click", function () { showEditForm(task); });
  detailActionsEl.appendChild(editBtn);

  var doneBtn = document.createElement("button");
  doneBtn.className = "detail-done";
  doneBtn.textContent = task.status === "done" ? "恢复为未完成" : "标记完成";
  doneBtn.addEventListener("click", async function () {
    var next = task.status === "done" ? "todo" : "done";
    await db.updateTask(task.id, { status: next });
    currentDetail.status = next;
    closeDetail();
    render();
  });
  detailActionsEl.appendChild(doneBtn);

  var delBtn = document.createElement("button");
  delBtn.className = "detail-del";
  delBtn.textContent = "删除";
  delBtn.addEventListener("click", async function () {
    await db.deleteTask(task.id);
    closeDetail();
    render();
  });
  detailActionsEl.appendChild(delBtn);

  detailOverlayEl.classList.remove("hidden");
}

function closeDetail() {
  detailOverlayEl.classList.add("hidden");
  currentDetail = null;
}

document.getElementById("detail-close").addEventListener("click", closeDetail);
detailOverlayEl.addEventListener("click", function (e) {
  if (e.target === detailOverlayEl) closeDetail();   // 点遮罩关闭
});

// 重新拉取一条任务的最新数据（AI 补充后刷新弹窗用）
async function refreshTask(id) {
  var tasks = await db.getTasks();
  for (var i = 0; i < tasks.length; i++) {
    if (tasks[i].id === id) return normTask(tasks[i]);
  }
  return null;
}

// ============ 详情弹窗：手动编辑表单 ============

// Date ↔ 输入框值的转换
function toLocalInput(d, dateOnly) {
  var v = d.getFullYear() + "-" +
    String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
  if (!dateOnly) v += "T" + hhmm(d);
  return v;
}

function fromLocalInput(v, dateOnly) {
  if (dateOnly) return v + "T00:00:00";
  return v + ":00";   // datetime-local 只到分钟，补上秒
}

function showEditForm(task) {
  detailBodyEl.innerHTML = "";
  detailActionsEl.innerHTML = "";

  var form = document.createElement("div");
  form.className = "edit-form";

  function row(labelText, control) {
    var r = document.createElement("div");
    r.className = "form-row";
    var lab = document.createElement("label");
    lab.textContent = labelText;
    r.appendChild(lab);
    r.appendChild(control);
    form.appendChild(r);
  }

  var titleIn = document.createElement("input");
  titleIn.type = "text";
  titleIn.value = task.title || "";
  row("标题", titleIn);

  var locIn = document.createElement("input");
  locIn.type = "text";
  locIn.value = task.location || "";
  locIn.placeholder = "留空 = 不要地点";
  row("地点", locIn);

  var startIn = document.createElement("input");
  startIn.type = task.all_day ? "date" : "datetime-local";
  if (task.start_time) startIn.value = toLocalInput(new Date(task.start_time), task.all_day);
  row("开始", startIn);

  var endIn = document.createElement("input");
  endIn.type = task.all_day ? "date" : "datetime-local";
  if (task.end_time) endIn.value = toLocalInput(new Date(task.end_time), task.all_day);
  row("结束", endIn);

  var allDayIn = document.createElement("input");
  allDayIn.type = "checkbox";
  allDayIn.checked = !!task.all_day;
  // 切换全天时同步切换时间输入框的类型
  allDayIn.addEventListener("change", function () {
    startIn.type = allDayIn.checked ? "date" : "datetime-local";
    endIn.type = allDayIn.checked ? "date" : "datetime-local";
  });
  row("全天", allDayIn);

  var priIn = document.createElement("select");
  [["high", "重要"], ["medium", "一般"], ["low", "不急"]].forEach(function (op) {
    var o = document.createElement("option");
    o.value = op[0];
    o.textContent = op[1];
    if (task.priority === op[0]) o.selected = true;
    priIn.appendChild(o);
  });
  row("重要性", priIn);

  var catIn = document.createElement("select");
  ["学习", "工作", "生活", "比赛", "其他"].forEach(function (c) {
    var o = document.createElement("option");
    o.value = c;
    o.textContent = c;
    if ((task.category || "其他") === c) o.selected = true;
    catIn.appendChild(o);
  });
  row("分类", catIn);

  var actions = document.createElement("div");
  actions.className = "form-actions";

  var save = document.createElement("button");
  save.className = "detail-done";
  save.textContent = "保存";
  save.addEventListener("click", async function () {
    var patch = {
      title: titleIn.value.trim() || task.title,
      location: locIn.value.trim() || null,
      all_day: allDayIn.checked,
      start_time: startIn.value ? fromLocalInput(startIn.value, allDayIn.checked) : null,
      end_time: endIn.value ? fromLocalInput(endIn.value, allDayIn.checked) : null,
      priority: priIn.value,
      category: catIn.value
    };
    try {
      await db.updateTask(task.id, patch);
      closeDetail();
      render();
    } catch (err) {
      showStatus(err.message, "error");
    }
  });
  actions.appendChild(save);

  var cancel = document.createElement("button");
  cancel.className = "detail-del";
  cancel.textContent = "取消";
  cancel.addEventListener("click", function () { openDetail(task); });
  actions.appendChild(cancel);

  form.appendChild(actions);
  detailBodyEl.appendChild(form);
}

// ============ 主输入框的"更新"意图 ============
// 用户说"之前记的班会改到周五晚上八点"→ AI 给出 match + updates →
// 前端按标题模糊匹配 → 确认后套用改动

// 最长公共连续子串长度（中文模糊匹配用；串都很短，DP 即可）
function longestCommonSubstring(a, b) {
  if (!a || !b) return 0;
  var m = a.length, n = b.length, best = 0, prev;
  var cur = new Array(n + 1).fill(0);
  for (var i = 1; i <= m; i++) {
    prev = cur; cur = new Array(n + 1).fill(0);
    for (var j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) best = cur[j];
      }
    }
  }
  return best;
}

// 匹配分数：直接包含=100；公共连续子串≥2 字=长度*10；
// 弱兜底：短关键词的字（去重）全部散落在标题里（如"还书"×"还图书馆的书"）
function matchScore(kw, title) {
  kw = (kw || "").trim(); title = (title || "").trim();
  if (!kw || !title) return 0;
  if (title.indexOf(kw) !== -1 || kw.indexOf(title) !== -1) return 100;
  var l = longestCommonSubstring(kw, title);
  if (l >= 2) return l * 10;
  var uniq = {}; kw.split("").forEach(function (c) { uniq[c] = 1; });
  var chars = Object.keys(uniq), hit = 0;
  chars.forEach(function (c) { if (title.indexOf(c) !== -1) hit++; });
  if (chars.length <= 4 && hit === chars.length) return hit * 5;
  return 0;
}

function findMatchTasks(keyword) {
  var kw = (keyword || "").trim();
  if (!kw) return [];
  return allTasks
    .map(function (t) { return { t: t, s: matchScore(kw, t.title) }; })
    .filter(function (x) { return x.t.status !== "done" && x.s > 0; })
    .sort(function (a, b) { return b.s - a.s; })
    .map(function (x) { return x.t; });
}

async function handleUpdateIntent(result, rawText) {
  var keyword = result.match || "";
  var matches = findMatchTasks(keyword);

  if (matches.length === 0) {
    showStatus("没找到和「" + keyword + "」相关的待办——是想新记一条吗？把事情完整说一遍试试", "clarify");
    return;
  }

  if (matches.length === 1) {
    showUpdateConfirm(matches[0], result.updates || {}, rawText);
    return;
  }

  // 多条匹配：列出候选让用户点
  confirmBarEl.innerHTML = "";
  confirmBarEl.classList.remove("hidden");
  var q = document.createElement("span");
  q.className = "confirm-q";
  q.textContent = "你说的是哪条「" + keyword + "」？";
  confirmBarEl.appendChild(q);
  matches.slice(0, 5).forEach(function (t) {
    var b = document.createElement("button");
    b.className = "confirm-btn medium";
    b.textContent = t.title;
    b.addEventListener("click", function () {
      applyUpdate(t, result.updates || {}, rawText);
    });
    confirmBarEl.appendChild(b);
  });
}

function showUpdateConfirm(task, updates, rawText) {
  confirmBarEl.innerHTML = "";
  confirmBarEl.classList.remove("hidden");
  var q = document.createElement("span");
  q.className = "confirm-q";
  q.textContent = "要更新「" + task.title + "」吗？";
  confirmBarEl.appendChild(q);

  var yes = document.createElement("button");
  yes.className = "confirm-btn medium";
  yes.textContent = "更新";
  yes.addEventListener("click", function () {
    applyUpdate(task, updates, rawText);
  });
  confirmBarEl.appendChild(yes);

  var no = document.createElement("button");
  no.className = "confirm-btn low";
  no.textContent = "不是这条";
  no.addEventListener("click", function () {
    confirmBarEl.classList.add("hidden");
    showStatus("好，把这件事完整说一遍，我重新记一条", "clarify");
  });
  confirmBarEl.appendChild(no);
}

async function applyUpdate(task, updates, rawText) {
  var clean = {};
  EDITABLE_FIELDS.forEach(function (k) {
    if (updates && k in updates) clean[k] = updates[k];
  });
  if (Object.keys(clean).length === 0) {
    showStatus("AI 没解析出要改什么，换个说法试试", "error");
    return;
  }
  clean.raw_input = (task.raw_input ? task.raw_input + " ＋ " : "") + rawText;
  try {
    await db.updateTask(task.id, clean);
    confirmBarEl.classList.add("hidden");
    showStatus("已更新「" + task.title + "」", "");
    render();
  } catch (err) {
    showStatus(err.message, "error");
  }
}

// ============ 壳模式（Electron 悬浮窗）============
// 只有 window.sj 存在（跑在 Electron 壳里）才启用；普通浏览器完全无感。
// 思路：把主页面的 输入卡片 / 确认条 / 追问卡 三块"搬"进壳面板，
//       addFlow / 确认 / 追问 逻辑一行不改，全部复用。

function setupShellDOM() {
  if (window.__shellReady) return;
  window.__shellReady = true;

  var shellPanel = document.getElementById("shell-panel");
  var shellBar = document.getElementById("shell-bar");
  if (!shellPanel || !shellBar) return;

  // 三块搬进壳面板（head 之后，顺序：输入 → 确认 → 追问）
  var inputCard = document.querySelector(".input-card");
  if (inputCard) shellPanel.appendChild(inputCard);
  if (confirmBarEl) shellPanel.appendChild(confirmBarEl);
  if (clarifyCardEl) shellPanel.appendChild(clarifyCardEl);

  // —— 壳内精简（只影响壳实例：.input-card 已搬进壳，浏览器不走这段）——
  inputEl.placeholder = "";                 // 去掉灰色提示字
  inputEl.rows = 1;                         // 单行速记
  addBtn.textContent = "✓";                 // “记下来”符号化
  addBtn.title = "记下来（回车）";
  var micBtn = document.getElementById("mic-btn");
  if (micBtn) micBtn.textContent = "🎙";    // “语音”符号化

  // 退出按钮：小条/面板各一个；stopPropagation 避免小条整体点击触发展开
  var barQuit = document.getElementById("shell-bar-quit");
  if (barQuit) barQuit.addEventListener("click", function (e) {
    e.stopPropagation();
    if (typeof window.sj.quit === "function") window.sj.quit();
  });
  var panelQuit = document.getElementById("shell-panel-quit");
  if (panelQuit) panelQuit.addEventListener("click", function (e) {
    e.stopPropagation();
    if (typeof window.sj.quit === "function") window.sj.quit();
  });

  // “⤢ 打开主窗”按钮：小条 / 面板 head 各一个（stopPropagation 免得小条的
  // “点击展开”也被触发）；双击任意处唤主窗的兜底在下面的 400ms 计时器里
  function openMainSafe() { if (typeof window.sj.openMain === "function") window.sj.openMain(); }
  var barOpen = document.getElementById("shell-bar-open");
  if (barOpen) barOpen.addEventListener("click", function (e) { e.stopPropagation(); openMainSafe(); });
  var panelOpen = document.getElementById("shell-panel-open");
  if (panelOpen) panelOpen.addEventListener("click", function (e) { e.stopPropagation(); openMainSafe(); });

  // —— 关键交互先绑：渲染数据放在后面，即使取不到数据也不能“点不动” ——
  // 小条点击 → 展开。本地先切显示，再通知主进程改窗口尺寸：
  // 旧壳没有 onState 回调时，光靠主进程回推会“窗口变大但页面还是小条”，
  // 所以本地先切一次，onState 存在时会再校正一遍（幂等）
  shellBar.addEventListener("click", function () {
    applyShellState("expanded");
    if (typeof window.sj.expand === "function") window.sj.expand();
  });

  // 输入卡刚搬进面板，补一次登录态外观（boot 里的 setShellAuthUI 跑在搬卡之前，锁不到卡）
  // 云 SDK 未就绪时 shellUpcoming 可能抛，单独兜住，不阻断上面的绑定
  try { setShellAuthUI(DB_CONFIG.USE_LOCAL || !overlayEl.classList.contains("hidden")); }
  catch (e) { if (window.console) console.error("setShellAuthUI 失败", e); }
  try { renderShellToday(); }
  catch (e) { if (window.console) console.error("小窗首帧渲染失败", e); }
  // 面板右上"—" → 收起（同样本地先切，不依赖主进程回调）
  var collapseBtn = document.getElementById("shell-collapse-btn");
  if (collapseBtn) collapseBtn.addEventListener("click", function () {
    applyShellState("collapsed");
    if (typeof window.sj.collapse === "function") window.sj.collapse();
  });
  // Esc → 收起
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      applyShellState("collapsed");
      if (typeof window.sj.collapse === "function") window.sj.collapse();
    }
  });

  // 双击小窗任意处（400ms 内两击，输入框/按钮除外）→ 唤出完整主窗口（v4.3）
  // 自己计时而不是用原生 dblclick：小条点一下就展开成面板，两击落点不在同一元素上，
  // 原生 dblclick 不会触发，自定义计时跨元素也能认出来
  var lastShellClick = 0;
  document.addEventListener("click", function (e) {
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "SELECT") return;
    var now = Date.now();
    if (now - lastShellClick < 400) {
      lastShellClick = 0;
      if (typeof window.sj.openMain === "function") window.sj.openMain();
    } else {
      lastShellClick = now;
    }
  }, true);
  // 壳里回车直接提交（紧凑速记，一句话一条；Shift+Enter 换行）
  inputEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); addFlow(); }
  });

  // 主进程推来状态 → 切"小条 / 面板"显示；展开时把光标丢进输入框
  // onState 是 v4.3 才加的接口，旧壳可能没有：缺了就跳过，不能让整个初始化中断
  if (typeof window.sj.onState === "function") {
    window.sj.onState(function (st) {
      applyShellState(st);
      if (st === "expanded") setTimeout(function () { inputEl.focus(); }, 120);
    });
  }

  // 提交成功后（且没有挂着的确认 / 追问）自动缩回小条
  new MutationObserver(function () {
    var txt = (statusEl.textContent || "").trim();
    var isErr = statusEl.className.indexOf("error") !== -1;
    if (!isErr && (txt.indexOf("已记录") === 0 || txt.indexOf("已更新") === 0)
        && confirmQueue.length === 0 && clarifyQueue.length === 0) {
      setTimeout(function () {
        if (inputEl.value.trim()) return;   // 用户已经在写下一句了，别把面板收走
        applyShellState("collapsed");
        if (typeof window.sj.collapse === "function") window.sj.collapse();
      }, 1100);
    }
  }).observe(statusEl, { childList: true, subtree: true, characterData: true });

  applyShellState("collapsed");   // 首帧默认收起
}

function applyShellState(state) {
  var bar = document.getElementById("shell-bar");
  var panel = document.getElementById("shell-panel");
  var mini = document.getElementById("shell-today-mini");
  if (!bar || !panel) return;
  if (state === "expanded") {
    bar.classList.add("hidden"); panel.classList.remove("hidden");
    if (mini) mini.classList.add("hidden");
    measureShellHeight();
  } else {
    bar.classList.remove("hidden"); panel.classList.add("hidden");
    if (mini) mini.classList.remove("hidden");
  }
}

// 重复任务的“实际发生时刻”：nextOccurrence 对 repeat 返回的是【日期】（命中当天 → 零点），
// 时分必须回到原 start_time 上。否则按时分判过期时，每天重复的事项会在 00:00 就被当成已过期。
function occurrenceAt(t, next) {
  if (!next) return null;
  if (t.repeat && t.start_time) {
    var s = new Date(t.start_time);
    var d = new Date(next);
    d.setHours(s.getHours(), s.getMinutes(), s.getSeconds(), 0);
    return d;
  }
  return new Date(next);
}

// —— 壳内“最近临近待办”：按实际发生时刻排序，取未完成的前 n 条 ——
// v4.4.2：默认只给“还没到点”的事项（过期的自动从小窗隐去）；
// 大窗列表走 renderTasks 全量渲染，完全不受这里影响，数据一条不丢。
function shellUpcoming(n, includePast) {
  var now = Date.now();
  return allTasks
    .filter(function (t) { return t.status !== "done"; })
    .map(function (t) { var next = nextOccurrence(t); return { t: t, next: next, at: occurrenceAt(t, next) }; })
    .filter(function (x) { return x.at && (includePast || x.at.getTime() >= now); })
    .sort(function (a, b) { return a.at - b.at; })
    .slice(0, n);
}
function shellEsc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function shellDayLabel(date) {
  var d = new Date(date);
  var dayDiff = Math.floor((startOfDay(d) - startOfDay(new Date())) / 86400000);
  var hm = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  if (dayDiff === 0) return "今天 " + hm;
  if (dayDiff === 1) return "明天 " + hm;
  if (dayDiff > 1 && dayDiff < 7) return "周" + WEEK_LABELS[d.getDay() === 0 ? 6 : d.getDay() - 1] + " " + hm;
  return (d.getMonth() + 1) + "月" + d.getDate() + "日";
}
function shellItemHtml(t) {
  var label = t.start_time ? shellDayLabel(new Date(t.start_time)) : "时间待定";
  return '<div class="shell-item"><span class="shell-item-dot"></span><span class="shell-item-title">' +
    shellEsc(t.title) + '</span><span class="shell-item-when">' + label + '</span></div>';
}
var shellLastSig = null;
function renderShellToday(force) {
  var full = document.getElementById("shell-today");
  var mini = document.getElementById("shell-today-mini");
  // 注意：shellUpcoming 返回的是 { t: 任务, next, at } 包装对象，
  // 取标题必须用 x.t（之前直接 map 进 shellItemHtml → 每条渲染成 "undefined"）
  // 渲染最多 20 条：滚动区高度固定，超出部分靠滚轮看（v4.3.3）
  var loggedOut = !DB_CONFIG.USE_LOCAL && overlayEl && !overlayEl.classList.contains("hidden");
  var items = shellUpcoming(20);
  // 内容签名（登录态 + id + 标题 + 发生时刻）：一样就跳过重绘，
  // 否则 30 秒一次的定时复查会把用户滚到底部的列表顶回顶部。
  var sig = (loggedOut ? "OUT|" : "IN|") + items.map(function (x) {
    return (x.t.id || "") + "~" + x.t.title + "~" + (x.at ? x.at.getTime() : "");
  }).join("|");
  if (!force && sig === shellLastSig) return;
  shellLastSig = sig;

  if (full) {
    full.innerHTML = items.length
      ? '<div class="shell-today-title">最近 ' + items.length + ' 条</div>' + items.map(function (x) { return shellItemHtml(x.t); }).join("")
      : '<div class="shell-today-empty">暂无临近待办</div>';
  }
  if (mini) {
    mini.innerHTML = loggedOut
      ? '<div class="shell-today-empty shell-need-login">⚠ 请先在主窗口登录</div>'
      : (items.length
          ? items.map(function (x) { return shellItemHtml(x.t); }).join("")
          : '<div class="shell-today-empty">暂无临近待办</div>');
  }
  measureShellHeight();
}

// 到点自动隐去：小窗开着不动，30 秒复查一次，过期事项自己消失（大窗数据不动）
if (window.sj) setInterval(function () { renderShellToday(); }, 30000);

// 窗口高度跟随内容（展开态才生效）——把“下面空太多”吃干净。
// 注意：旧实现用 scrollHeight——面板是 overflow:auto 的盒子，scrollHeight=max(内容,盒子)，
// 恒等于窗口高度，窗口永远收不下去，底部空一大块。现在面板 height:auto，
// offsetHeight = 真实内容高，+16 是上下透明边距。
function measureShellHeight() {
  if (!window.sj || !window.sj.resize) return;
  var p = document.getElementById("shell-panel");
  if (!p || p.classList.contains("hidden")) return;
  var h = p.offsetHeight + 16;
  if (h < 200) h = 200;
  if (h > 560) h = 560;
  window.sj.resize(h);
}

// ============ “唤起小窗”按钮 ============
// 两种运行形态各走各的路，互不干扰：
// ① 桌面应用内（window.app 存在）：点按钮 → 直连 IPC 唤起/收起悬浮小窗，
//    不经过浏览器、不弹系统确认框，最顺。
// ② 普通浏览器（window.app 不存在）：走 suji:// 自定义协议 → 浏览器弹
//    “是否打开外部应用”确认 → 拉起/唤醒速记.exe。exe 没装时浏览器只会没反应，无害。
// （悬浮小窗里这个按钮被 CSS 隐藏，绑不绑都行，这里统一绑）
var invokeFab = document.getElementById("invoke-shell-fab");
if (invokeFab) {
  invokeFab.addEventListener("click", function () {
    // ① 桌面应用内：直连
    if (window.app && typeof window.app.toggleMini === "function") {
      window.app.toggleMini();
      return;
    }
    // ② 浏览器：suji:// 协议拉起 exe
    var a = document.createElement("a");
    a.href = "suji://show";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
}

// 启动
function init() {
  // 壳模式骨架优先：小条 / 面板的样式与点击绑定不依赖云端 SDK。
  // 历史教训：setupShellDOM 原来挂在 boot().then() 里，一次 getSession 失败
  // （CDN 上的 SDK 没加载）就让小窗既没有列表、也点不动——壳的骨架比会话重要。
  if (window.sj && window.sj.isShell) {
    document.body.classList.add("shell-mode");
    try { setupShellDOM(); } catch (e) { if (window.console) console.error("壳初始化失败", e); }
  }
  boot().then(function () {
    if (!window.sj || !window.sj.isShell) return;   // 浏览器里：走上面正常流程即可
    // 没登录先展开，露出登录卡；登录过就保持收起小条
    var loggedIn = DB_CONFIG.USE_LOCAL || !userBtnEl.classList.contains("hidden");
    if (!loggedIn && typeof window.sj.expand === "function") window.sj.expand();
  }).catch(function (e) {
    if (window.console) console.error("boot 出错", e);
    // 云端没起来也让壳能给出反馈，而不是静默无响应
    if (window.sj && window.sj.isShell) {
      try { showStatus("云端连接失败，请检查网络后重开小窗", "error"); } catch (err) {}
    }
  });
}
init();
