/* ============================================================
 * db.js —— 数据层（双模式）
 *
 * USE_LOCAL = true  → localStorage，数据只在本机浏览器（当前默认）
 * USE_LOCAL = false → WorkBuddy 云数据库，跨设备同步（应用发布后启用）
 *
 * 对外四个函数，全部返回 Promise（界面代码统一 await，不用关心模式）：
 *   db.getTasks()              读全部
 *   db.saveTask(task)          存一条
 *   db.updateTask(id, patch)   改一条（部分字段）
 *   db.deleteTask(id)          删一条
 * ============================================================ */

var DB_CONFIG = {
  USE_LOCAL: false,  // 已发布（2026-11-23）：云端模式，跨设备同步生效
  TABLE: "tasks"
};

var db = (function () {
  var STORAGE_KEY = "suj_tasks";

  // —— 本地模式工具 ——
  function readAll() {
    var raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  }

  function writeAll(tasks) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }

  function newId() {
    return "t-" + Date.now() + "-" + Math.floor(Math.random() * 10000);
  }

  // —— 云端模式工具 ——
  function cloudDb() {
    return getCloud().database;   // getCloud 定义在 cloud.js
  }

  // 云端接口统一返回 { data, error }，这里把 error 转成异常抛出
  function unwrap(res) {
    if (res.error) {
      throw new Error(res.error.message || "数据库请求失败");
    }
    return res.data;
  }

  // —— 对外接口 ——

  // 读全部待办（本地模式首次打开自动灌种子数据；云端模式读真实数据）
  async function getTasks() {
    if (DB_CONFIG.USE_LOCAL) {
      var tasks = readAll();
      if (tasks.length === 0) {
        tasks = SEED_TASKS.slice();
        writeAll(tasks);
      }
      return tasks;
    }
    return unwrap(await cloudDb()
      .from(DB_CONFIG.TABLE)
      .select("*")
      .order("created_at", { ascending: false }));
  }

  // 存一条。task 至少要有 title / raw_input，
  // 其他字段（时间三件套 / 地点 / 重复规则 / 优先级 / 分类）由 AI 解析给出
  async function saveTask(task) {
    var record = {
      title: task.title,
      raw_input: task.raw_input || "",
      location: task.location || null,          // 地点，没有则 null
      start_time: task.start_time || null,      // 开始/截止时间（ISO）或 null
      end_time: task.end_time || null,          // 结束时间（仅区间事件有）
      all_day: task.all_day || false,           // 全天事件
      repeat: task.repeat ? JSON.stringify(task.repeat) : null,  // 重复规则 JSON 串，如 {"weekly":[1,3,5]}
      priority: task.priority || "medium",      // high / medium / low
      category: task.category || "其他",         // 学习/工作/生活/比赛/其他
      status: task.status || "todo",            // todo / done
      notify_at: task.start_time || null        // 提醒时间（微信推送用，先默认=开始时间）
    };

    if (DB_CONFIG.USE_LOCAL) {
      record.id = newId();
      record.created_at = new Date().toISOString();
      var tasks = readAll();
      tasks.push(record);
      writeAll(tasks);
      return record;
    }

    // 云端：不传 owner_id / created_at / id —— 数据库自动填（服务端决定归属，
    // 前端传了反而会被安全策略拒绝）。insert 后接 .select() 拿回完整记录
    var rows = unwrap(await cloudDb()
      .from(DB_CONFIG.TABLE)
      .insert(record)
      .select());
    return rows[0];
  }

  // 改一条：patch 里放要改的字段，比如 { status: "done" }
  async function updateTask(id, patch) {
    // repeat 是对象时（AI 返回的补丁）序列化成 JSON 串再入库
    if (patch.repeat && typeof patch.repeat === "object") {
      patch = Object.assign({}, patch, { repeat: JSON.stringify(patch.repeat) });
    }
    if (DB_CONFIG.USE_LOCAL) {
      var tasks = readAll();
      for (var i = 0; i < tasks.length; i++) {
        if (tasks[i].id === id) {
          for (var key in patch) tasks[i][key] = patch[key];
          break;
        }
      }
      writeAll(tasks);
      return;
    }

    // 云端：update 后接 .select()，返回空数组说明这行不是你的（安全策略拦了）
    var rows = unwrap(await cloudDb()
      .from(DB_CONFIG.TABLE)
      .update(patch)
      .eq("id", id)
      .select());
    if (rows.length === 0) {
      throw new Error("没有改动任何记录——这条待办可能不存在或不是你的");
    }
  }

  // 删一条
  async function deleteTask(id) {
    if (DB_CONFIG.USE_LOCAL) {
      var tasks = readAll();
      var out = [];
      for (var i = 0; i < tasks.length; i++) {
        if (tasks[i].id !== id) out.push(tasks[i]);
      }
      writeAll(out);
      return;
    }

    var rows = unwrap(await cloudDb()
      .from(DB_CONFIG.TABLE)
      .delete()
      .eq("id", id)
      .select());
    if (rows.length === 0) {
      throw new Error("没有删除任何记录——这条待办可能不存在或不是你的");
    }
  }

  return {
    getTasks: getTasks,
    saveTask: saveTask,
    updateTask: updateTask,
    deleteTask: deleteTask
  };
})();
