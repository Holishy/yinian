/* ============================================================
 * ai.js —— AI 拆解层
 * 两个入口：
 *   aiParse(text)          一句话 → 新建/更新意图 + 结构化 JSON
 *   aiRefine(task, text)   针对已有待办的补充 → 字段更新补丁
 *
 * 配置区在下面：MOCK=true 用 mock-data.js 离线调试，false 走真实 API
 * ============================================================ */

// ============ 配置区：默认 AI 服务地址（不含任何密钥） ============
// 【重要】这里刻意不内置 API Key。
// 前端 JS 里的 key 任何人按 F12 都能看到，等于把额度公开给所有人用。
// 每个用户必须在「👤 用户 → AI 识别服务」里填自己的 Key，只存本机浏览器。
var AI_CONFIG = {
  MOCK: false,     // false = 真实 API；想离线调试改回 true

  API_URL: "https://maas.whu.edu.cn/v1/chat/completions",  // 默认接口（公开信息，不含密钥）
  MODEL: "glm",      // 默认模型名
  API_KEY: ""        // 故意留空：不再提供任何内置 key
};
// =========================================================

// —— 用户自带的 AI 配置：存 localStorage（只在本机，不上云、不跨设备） ——
var AI_USER_STORE = "yinian_ai_config";

// 接口地址归一化：用户按各家文档填的通常是 base URL（如 https://api.deepseek.com/v1），
// 直接 POST 到 base 会 404 —— 没写 /chat/completions 就自动补上。
// 这坑真实踩过：填 https://maas.whu.edu.cn/v1 报 HTTP 404。
function normalizeAIUrl(u) {
  var s = String(u || "").trim().replace(/\/+$/, "");   // 去掉尾部斜杠
  if (!s) return "";
  if (/\/chat\/completions$/i.test(s)) return s;        // 已经是完整地址
  return s + "/chat/completions";
}

// ready=false 表示还没配 key —— 此时 AI 功能不可用，页面会引导去用户页
function getActiveAI() {
  try {
    var s = JSON.parse(localStorage.getItem(AI_USER_STORE) || "null");
    var key = s && String(s.key || "").trim();
    if (key) {
      return {
        url: normalizeAIUrl(s.url || AI_CONFIG.API_URL),
        model: String(s.model || AI_CONFIG.MODEL).trim(),
        key: key,
        custom: true,
        ready: true
      };
    }
  } catch (e) { /* 存坏了就当没配，别把整个应用拖死 */ }

  return {
    url: AI_CONFIG.API_URL,
    model: AI_CONFIG.MODEL,
    key: "",
    custom: false,
    ready: false
  };
}

// 存之前统一归一化地址，保证页面回填的就是真正会请求的地址
function saveUserAI(cfg) {
  localStorage.setItem(AI_USER_STORE, JSON.stringify({
    url: normalizeAIUrl(cfg.url || AI_CONFIG.API_URL),
    model: String(cfg.model || AI_CONFIG.MODEL).trim(),
    key: String(cfg.key).trim()
  }));
}

function clearUserAI() {
  localStorage.removeItem(AI_USER_STORE);
}

// 拼请求体：thinking 只对 glm 生效，第三方服务多传未知字段可能直接 400
function buildBody(conf, systemPrompt, userText) {
  var body = {
    model: conf.model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userText }
    ],
    temperature: 0.1
  };
  if (conf.model.indexOf("glm") === 0) body.thinking = { type: "disabled" };
  return body;
}

// —— 时间字符串（两个提示词共用） ——
function nowString() {
  var now = new Date();
  var week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][now.getDay()];
  return now.getFullYear() + "-" +
    String(now.getMonth() + 1).padStart(2, "0") + "-" +
    String(now.getDate()).padStart(2, "0") + " " +
    String(now.getHours()).padStart(2, "0") + ":" +
    String(now.getMinutes()).padStart(2, "0") +
    "（" + week + "）";
}

// 系统提示词 v3：双意图（新建/更新）+ 地点把握度 + 重复规则 + 多事项拆分
function buildSystemPrompt() {
  return "你是一个待办事项解析器。用户会输入一句或多句口语化的中文，其中可能包含一个或多个待办事项。\n" +
    "\n" +
    "【第一步：判断意图】\n" +
    "- 用户在记录新事项 → intent = \"create\"\n" +
    "- 用户在修改或补充之前记过的事项（如\"之前记的班会改到周五晚上八点\"\"上次说的那件事地点在教四\"）→ intent = \"update\"，并给出 match 和 updates\n" +
    "\n" +
    "【create：提取所有新事项】\n" +
    "用户可能一次说好几件事：一句话里有多个分句（逗号、分号、\"然后\"\"顺便\"连接），或粘贴多行清单（每行一条或多条）。全部拆出来，每件事一条，不要遗漏也不要合并。为每一条生成：\n" +
    "- title：简短的任务标题，动宾结构，去掉时间和地点信息，不超过 20 个字\n" +
    "- location：事件地点。明确说出的地点（\"在图书馆自习\"\"去教五上课\"）填地点且 location_confidence = \"certain\"；根据场景推断的（\"打球\"→操场）填推断值且 location_confidence = \"guessed\"；完全没提地点填 null 且 location_confidence = \"none\"\n" +
    "- start_time：开始或截止时间，ISO 8601 格式。只要句子里出现任何时间线索就必须提取，不要轻易填 null：有具体钟点（\"三点\"\"15:00\"）直接换算；只给时段没给钟点（\"上午\"\"中午\"\"下午\"\"晚上\"\"早上\"）就给合理默认钟点（上午 09:00、中午 12:00、下午 15:00、晚上 20:00，all_day=false）；只给日期没给时段（\"明天\"\"周五\"）填当天 00:00:00 且 all_day=true；\"周末\"\"这周\"\"月底\"等宽泛词尽量定位到合理日期。只有完全没有任何时间信息时才填 null\n" +
    "- end_time：结束时间，ISO 8601。仅当用户说了时间区间（如\"下午三点到五点开会\"\"周末两天\"）才填；否则 null\n" +
    "- all_day：只提到日期、没提到具体时刻时为 true；否则 false\n" +
    "- repeat：重复规则。周期性安排（\"每周一三五\"\"每天\"\"每个周末\"）填：每周类 {\"weekly\":[1,3,5]}（0=周日，1=周一…6=周六）、每天 {\"daily\":true}；非周期性填 null\n" +
    "- priority：high / medium / low。出现\"很重要\"\"必须\"\"别忘\"等词或硬性 deadline 用 high；\"顺便\"\"有空\"用 low；默认 medium\n" +
    "- priority_source：用户原话里明确说了重要等级（\"很重要\"\"必须\"\"别忘\"\"顺便\"\"有空\"等信号词）→ \"user\"；是你根据任务性质推断的 → \"ai\"\n" +
    "- priority_confidence：你对这条优先级判断的把握。绝大多数情况你都能判断：有等级信号词、或任务性质明显（考试/缴费/截止→high，顺便/有空/剪指甲→low，普通安排→medium）→ 填 \"certain\"。只有用户没给任何轻重线索、且这件事确实可高可低难以下判定时才填 \"uncertain\"（前端会因此去问用户，所以 uncertain 要极少用；若只是拿不准该选哪一级，选最贴近的那级并填 certain）\n" +
    "- category：从 学习 / 工作 / 生活 / 比赛 / 其他 中选一个\n" +
    "- need_clarify：任务本身或时间太模糊（如\"有空时\"\"找时间\"）时为 true\n" +
    "- clarify_question：need_clarify 为 true 时，生成一句自然的追问；否则为 null\n" +
    "\n" +
    "【update：修改已有事项】\n" +
    "- match：要修改/查找事项的核心短名，只给 2-4 个最核心的事件字（如\"台球\"\"还书\"\"班会\"），去掉\"那个/那件/上次/记的/那次/局/算了\"等修饰词，方便前端模糊匹配到已记任务\n" +
    "- updates：只包含用户提到要改的字段，可选 title / location / start_time / end_time / all_day / repeat / priority / category，字段格式同 create\n" +
    "\n" +
    "只输出 JSON，不要输出任何其他文字。格式：\n" +
    "新建：{\"intent\":\"create\",\"tasks\":[{\"title\":\"...\",\"location\":\"...或null\",\"location_confidence\":\"certain\",\"start_time\":\"...或null\",\"end_time\":\"...或null\",\"all_day\":false,\"repeat\":null,\"priority\":\"...\",\"priority_source\":\"user或ai\",\"priority_confidence\":\"certain或uncertain\",\"category\":\"...\",\"need_clarify\":false,\"clarify_question\":null}]}\n" +
    "更新：{\"intent\":\"update\",\"match\":\"...\",\"updates\":{\"start_time\":\"...\",\"location\":\"...\"}}\n" +
    "\n" +
    "当前时间：" + nowString();
}

// 补充/追问的提示词：给定一条已有待办 + 用户的一句补充，输出要更新的字段
// 详情弹窗的“AI 补充”和追问卡的“回答”都走这里
function buildRefinePrompt(task) {
  var fields = {
    title: task.title,
    location: task.location,
    start_time: task.start_time,
    end_time: task.end_time,
    all_day: task.all_day,
    repeat: task.repeat,
    priority: task.priority,
    category: task.category
  };
  return "你是待办事项更新助手。用户会针对下面这条已有待办说一句补充或修改的话（如\"改到周五下午\"\"地点在教四201\"\"其实不重要\"\"改成每周一三五去\"）。\n" +
    "\n" +
    "当前待办：" + JSON.stringify(fields) + "\n" +
    "\n" +
    "根据用户的话，只输出需要更新的字段的 JSON，没提到的字段不要输出：\n" +
    '{"title":"...","location":"...或null","start_time":"...或null","end_time":"...或null","all_day":false,"repeat":null或{"weekly":[1,3,5]}或{"daily":true},"priority":"high/medium/low","category":"..."}\n' +
    "\n" +
    "如果用户的话和这条待办无关、或没有可更新的信息，输出 {}\n" +
    "\n" +
    "只输出 JSON，不要输出任何其他文字。\n" +
    "\n" +
    "当前时间：" + nowString();
}

// 主入口 1：一句话 → 新建或更新意图
// 返回 { intent: "create", tasks: [...] } 或 { intent: "update", match: "...", updates: {...} }
async function aiParse(text) {
  if (AI_CONFIG.MOCK) {
    // 假模式：延迟 600ms 模拟网络请求，让加载状态看得见
    await new Promise(function (r) { setTimeout(r, 600); });
    return mockParse(text);
  }
  return callAPI(buildSystemPrompt(), text);
}

// 主入口 2：针对已有待办的补充 → 字段更新补丁
async function aiRefine(task, userText) {
  if (AI_CONFIG.MOCK) {
    await new Promise(function (r) { setTimeout(r, 600); });
    return mockRefine(task, userText);
  }
  return callAPI(buildRefinePrompt(task), userText);
}

// —— mock 模式的补充解析（本地调试用，规则很粗） ——
function mockRefine(task, text) {
  var patch = {};
  var d = text.match(/(今天|明天|后天|周[一二三四五六日天])/);
  var t = text.match(/(\d{1,2}):(\d{2})/);
  if (d || t) patch.start_time = "2026-11-26T15:00:00";
  var loc = text.match(/(?:在|去|到)([\u4e00-\u9fa5]{2,8})/);
  if (loc) patch.location = loc[1];
  if (/重要/.test(text)) patch.priority = "high";
  if (/不急|不重要/.test(text)) patch.priority = "low";
  return patch;
}

// —— 真实 API 调用（OpenAI 兼容格式，绝大多数 token 池都是这个格式） ——
// thinking disabled：glm 是推理模型，解析/补充这类结构化任务用不着长思考，
// 关掉后实测 ~7s → ~4s（2026-11-23）
// v4.5：只认「用户自带」的 key（用户页配置），没配就不工作 —— 不再有任何内置 key 兜底
async function callAPI(systemPrompt, userText) {
  var conf = getActiveAI();

  if (!conf.ready) {
    throw new Error("AI 服务还没配置：点右上角「👤 用户」→ AI 识别服务，填上你自己的 API Key");
  }

  var response = await fetch(conf.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + conf.key
    },
    body: JSON.stringify(buildBody(conf, systemPrompt, userText))
  });

  if (!response.ok) {
    var extra = "";
    if (response.status === 404) {
      extra = " —— 接口地址可能不对（填 base URL 如 https://api.deepseek.com/v1，会自动补 /chat/completions）";
    } else if (response.status === 401 || response.status === 403) {
      extra = " —— Key 无效或没有该模型的权限";
    } else if (response.status === 429) {
      extra = " —— 请求太频繁或额度用完了";
    }
    throw new Error("AI 请求失败：HTTP " + response.status + extra + "。去「👤 用户」检查配置");
  }

  var data = await response.json();
  var msg = data.choices[0].message;

  // glm 是推理模型：先输出思考过程（reasoning_content），最终答案在 content。
  // 正常情况 content 有值；极少数被截断时 content 为空，兜底从思考内容里找 JSON
  var content = msg.content || msg.reasoning_content || "";
  if (!content) {
    throw new Error("AI 没有返回内容（可能被截断），请重试");
  }
  return extractJSON(content);
}

// 用户页「保存并测试」：发一条极短请求，确认地址/key/模型名能通
// 只看 HTTP 状态，不解析内容——测试的目的不是拿到答案
async function aiTestKey(cfg, timeoutMs) {
  var conf = { url: cfg.url, model: cfg.model, key: cfg.key, custom: true };
  var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  var timer = null;

  if (ctrl) {
    timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 20000);
  }

  try {
    var body = buildBody(conf, "你是一个测试探针。", "只回复 ok");
    body.max_tokens = 16;

    var res = await fetch(conf.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + conf.key
      },
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    });

    if (!res.ok) {
      var detail = "";
      try {
        var j = await res.json();
        detail = (j.error && (j.error.message || j.error.type)) || "";
      } catch (e) { /* 响应不是 JSON，就算了 */ }
      return { ok: false, message: "HTTP " + res.status + (detail ? "：" + detail : "") };
    }
    return { ok: true, message: "连通正常" };
  } catch (err) {
    var m = err && err.name === "AbortError"
      ? "请求超时（20 秒）"
      : (err.message || "请求失败");
    // 浏览器 CORS 被拦时 fetch 只会抛 TypeError: Failed to fetch，看不出原因
    if (/failed to fetch|networkerror|load failed/i.test(m)) {
      m += " —— 多半是这个接口不允许浏览器跨域访问（CORS），换一个 OpenAI 兼容接口试试";
    }
    return { ok: false, message: m };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// —— 从 AI 回复里抠出 JSON ——
// 模型偶尔会在 JSON 外面包一层 ```json ``` 或加句废话，这里做兼容
function extractJSON(content) {
  var cleaned = content.replace(/```json/g, "").replace(/```/g, "").trim();
  var start = cleaned.indexOf("{");
  var end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("AI 回复里找不到 JSON");
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}
