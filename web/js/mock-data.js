/* ============================================================
 * mock-data.js —— 假 AI 和种子数据
 * 作用：离线调试时跑通"输入 → 解析 → 列表"全流程
 * 数据结构和 ai.js 的真实输出保持一致（v3）：
 *   title / location / location_confidence / start_time / end_time /
 *   all_day / repeat / priority / category / need_clarify / clarify_question
 * 外层包装 intent: "create" / "update"
 * ============================================================ */

// 生成相对日期的 ISO 时间串：offsetDays 天后的 hour:minute
function iso(offsetDays, hour, minute) {
  var d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

// 假 AI：根据关键词匹配，返回"AI 应该解析出的样子"
// 覆盖：明确时间 / 全天事件 / 时间区间 / 地点提取（明确/推断）/ 模糊时间 /
// 无时间 / 重复规则 / 更新意图
var MOCK_RULES = [
  {
    match: /改到|换成|别在|推迟/,
    build: function () {
      return { intent: "update", match: "班会", updates: { start_time: iso(2, 20, 0), location: "教五102" } };
    }
  },
  {
    match: /每周|每天|跑步|健身/,
    build: function () {
      return { tasks: [
        { title: "晚上跑步", location: "操场", location_confidence: "guessed", start_time: iso(0, 20, 0), end_time: null, all_day: false, repeat: { weekly: [1, 3, 5] }, priority: "medium", priority_source: "ai", category: "生活", need_clarify: false, clarify_question: null }
      ]};
    }
  },
  {
    match: /高数|作业/,
    build: function () {
      return { tasks: [
        { title: "交高数作业", location: null, location_confidence: "none", start_time: iso(1, 15, 0), end_time: null, all_day: false, priority: "high", priority_source: "ai", category: "学习", need_clarify: false, clarify_question: null }
      ]};
    }
  },
  {
    match: /还书|图书馆.*书|书.*图书馆/,
    build: function () {
      return { tasks: [
        { title: "还图书馆的书", location: "图书馆", location_confidence: "certain", start_time: iso(3, 0, 0), end_time: null, all_day: true, repeat: null, priority: "medium", priority_source: "user", category: "生活", need_clarify: false, clarify_question: null }
      ]};
    }
  },
  {
    match: /班会|开会/,
    build: function () {
      return { tasks: [
        { title: "参加班会", location: "教四201", location_confidence: "certain", start_time: iso(0, 20, 0), end_time: iso(0, 21, 0), all_day: false, repeat: null, priority: "medium", priority_source: "user", category: "学习", need_clarify: false, clarify_question: null }
      ]};
    }
  },
  {
    match: /打球|球/,
    build: function () {
      return { tasks: [
        { title: "和室友打球", location: "操场", location_confidence: "guessed", start_time: iso(0, 19, 0), end_time: iso(0, 21, 0), all_day: false, repeat: null, priority: "low", priority_source: "ai", category: "生活", need_clarify: false, clarify_question: null }
      ]};
    }
  },
  {
    match: /酱油|快递|外卖/,
    build: function () {
      return { tasks: [
        { title: "取快递 / 买东西", location: "菜鸟驿站", location_confidence: "guessed", start_time: null, end_time: null, all_day: false, repeat: null, priority: "low", priority_source: "user", category: "生活", need_clarify: false, clarify_question: null }
      ]};
    }
  },
  {
    match: /有空|找时间|再说/,
    build: function () {
      return { tasks: [
        { title: "打扫宿舍", location: "宿舍", location_confidence: "certain", start_time: null, end_time: null, all_day: false, repeat: null, priority: "low", priority_source: "ai", priority_confidence: "uncertain", category: "生活", need_clarify: true, clarify_question: "大概想安排在哪天？我可以到时候提醒你" }
      ]};
    }
  },
  {
    match: /论文|报告/,
    build: function () {
      return { tasks: [
        { title: "交课程论文", location: null, location_confidence: "none", start_time: iso(12, 23, 59), end_time: null, all_day: false, repeat: null, priority: "high", priority_source: "ai", category: "学习", need_clarify: false, clarify_question: null }
      ]};
    }
  }
];

// 假解析函数：ai.js 的 MOCK 模式会调用它
// 匹配不到任何规则时，返回一个兜底结果（标题截前 20 字，时间待定）
function mockParse(text) {
  var result = null;
  for (var i = 0; i < MOCK_RULES.length; i++) {
    if (MOCK_RULES[i].match.test(text)) {
      result = MOCK_RULES[i].build();
      break;
    }
  }
  if (!result) {
    result = { tasks: [
      { title: text.slice(0, 20), location: null, location_confidence: "none", start_time: null, end_time: null, all_day: false, repeat: null, priority: "medium", priority_source: "ai", category: "其他", need_clarify: false, clarify_question: null }
    ]};
  }
  if (!result.intent) result.intent = "create";   // 兼容：老规则没写 intent 的补上
  return result;
}

// 种子数据：本地模式第一次打开时列表不是空的
// 覆盖各种形态：全天 / 时间区间 / 有地点 / 无时间 / 重复 / 已完成
var SEED_TASKS = [
  { id: "seed-1", title: "交高数作业", raw_input: "明天下午三点前交高数作业", location: null, start_time: iso(1, 15, 0), end_time: null, all_day: false, repeat: null, priority: "high", priority_source: "ai", category: "学习", status: "todo", notify_at: iso(1, 14, 45), created_at: new Date().toISOString() },
  { id: "seed-2", title: "还图书馆的书", raw_input: "周五之前记得还图书馆的书", location: "图书馆", start_time: iso(3, 0, 0), end_time: null, all_day: true, repeat: null, priority: "medium", priority_source: "user", category: "生活", status: "todo", notify_at: iso(3, 8, 0), created_at: new Date().toISOString() },
  { id: "seed-3", title: "和室友打球", raw_input: "晚上七点到九点去操场打球", location: "操场", start_time: iso(0, 19, 0), end_time: iso(0, 21, 0), all_day: false, repeat: null, priority: "low", priority_source: "ai", category: "生活", status: "todo", notify_at: null, created_at: new Date().toISOString() },
  { id: "seed-4", title: "参加班会", raw_input: "今晚八点在教四201开班会", location: "教四201", start_time: iso(0, 20, 0), end_time: iso(0, 21, 0), all_day: false, repeat: null, priority: "medium", priority_source: "user", category: "学习", status: "todo", notify_at: null, created_at: new Date().toISOString() },
  { id: "seed-5", title: "准备比赛答辩 PPT", raw_input: "下个月比赛答辩，得提前准备PPT", location: null, start_time: iso(15, 0, 0), end_time: null, all_day: true, repeat: null, priority: "high", priority_source: "ai", category: "比赛", status: "todo", notify_at: null, created_at: new Date().toISOString() },
  { id: "seed-6", title: "取快递", raw_input: "顺便去菜鸟驿站取个快递", location: "菜鸟驿站", start_time: null, end_time: null, all_day: false, repeat: null, priority: "low", priority_source: "ai", category: "生活", status: "todo", notify_at: null, created_at: new Date().toISOString() },
  { id: "seed-7", title: "背单词", raw_input: "明早叫我起来背单词", location: null, start_time: iso(1, 7, 30), end_time: null, all_day: false, repeat: { daily: true }, priority: "medium", category: "学习", status: "done", notify_at: null, created_at: new Date().toISOString() }
];
