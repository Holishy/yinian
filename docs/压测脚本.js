// ============================================================
// 一念 · 26 例句压测（浏览器 console 版）
//
// 用法（三步）：
//   1. Chrome/Edge 打开线上页面并登录（AI Key 已在「👤 用户」里配好）
//   2. F12 → Console，粘贴本文件全部内容，回车
//      （Chrome 可能拦粘贴：先在 console 输入 allow pasting 回车，再粘）
//   3. 等约 2 分钟（26 次真实 API 调用，每次间隔 1.5s 防限流），
//      跑完把 console 全部输出复制发回。
//
// 判定：22/26 达标（验收线）；第 20 条（"什么都不想干"）编造假任务 = 一票否决。
// 日期断言全部相对"运行当天"动态换算，哪天跑都对。
// ============================================================
(async function () {
  if (typeof aiParse !== "function") {
    console.error("❌ 没找到 aiParse —— 请在「一念」线上页面（同一个标签页）里跑本脚本");
    return;
  }
  var conf = getActiveAI();
  if (!conf || !conf.ready) {
    console.error("❌ AI Key 没配：右上角「👤 用户」→ AI 识别服务，先保存并测试通过");
    return;
  }
  console.log("==== 一念 26 例句压测 ====");
  console.log("模型 " + conf.model + " @ " + conf.url);
  console.log("开始：26 条 × ~4s ≈ 2 分钟，期间别关标签页\n");

  // ---------- 日期工具（全部相对运行当天） ----------
  function pad(n) { return String(n).padStart(2, "0"); }
  function YMD(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function HM(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function D(off) { var d = new Date(); d.setDate(d.getDate() + off); return d; }
  // 距今最近的下一个周几（不含今天）；forceNext 再加一周
  function DOW(target, forceNext) {
    var cur = new Date().getDay();
    var diff = (target - cur + 7) % 7; if (diff === 0) diff = 7;
    return D(diff + (forceNext ? 7 : 0));
  }
  function nextMonthOf(md) { // 下一个出现的目标月日（如 12-01）
    var now = new Date(), y = now.getFullYear();
    var t = new Date(y, md.m - 1, md.d);
    if (t <= now) t = new Date(y + 1, md.m - 1, md.d);
    return t;
  }
  function tDate(t) { return t && t.start_time ? YMD(new Date(t.start_time)) : "(无)"; }
  function tTime(t) { return t && t.start_time ? HM(new Date(t.start_time)) : "(无)"; }
  function tEndDate(t) { return t && t.end_time ? YMD(new Date(t.end_time)) : "(无)"; }
  function A(cond, I, msg) { if (!cond) I.push(msg); }
  function findTask(tasks, kw) {
    return tasks.find(function (t) { return (t.title || "").indexOf(kw) !== -1; });
  }

  var TODAY = YMD(new Date());
  var FRIDAY = YMD(DOW(5)), SUNDAY = YMD(DOW(0)), SATURDAY = YMD(DOW(6));
  var NEXT_FRIDAY = YMD(DOW(5, true)), THURSDAY = YMD(DOW(4));

  // ---------- 26 例句 + 断言 ----------
  // expect(o, I)：o = aiParse 输出，I = 问题列表（空 = 通过）
  var CASES = [
    { n: 1, input: "明天下午三点前交高数作业", expect: function (o, I) {
        A(o.intent === "create", I, "intent 应为 create，实际 " + o.intent);
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = findTask(ts, "高数") || ts[0];
        if (t) {
          A((t.title || "").indexOf("高数") !== -1, I, "title 应含「高数」，实际「" + t.title + "」");
          A(tDate(t) === YMD(D(1)), I, "日期应=明天，实际 " + tDate(t));
          A(tTime(t) === "15:00", I, "时分应 15:00，实际 " + tTime(t));
          A(!t.all_day, I, "all_day 应 false");
        }
      }},
    { n: 2, input: "周五之前记得还图书馆的书", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(/还.*(书|图书馆)|图书馆.*还/.test(t.title || ""), I, "title 应含还书语义，实际「" + t.title + "」");
          A(tDate(t) === FRIDAY || tDate(t) === THURSDAY, I, "日期应=周五(或周四)，实际 " + tDate(t) + "（期望 " + FRIDAY + "）");
          A(t.all_day === true, I, "只提日期应 all_day=true");
          A(t.priority === "high" || t.priority === "medium", I, "priority 实际 " + t.priority + "（记录用）");
        }
      }},
    { n: 3, input: "今晚八点开班会，别迟到", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("班会") !== -1, I, "title 应含「班会」，实际「" + t.title + "」");
          A(tDate(t) === TODAY, I, "「今晚」应=今天，实际 " + tDate(t));
          A(tTime(t) === "20:00", I, "时分应 20:00，实际 " + tTime(t));
          A(t.priority === "high", I, "「别迟到」应 high，实际 " + t.priority);
        }
      }},
    { n: 4, input: "帮我记一下，回来的时候带一瓶酱油", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("酱油") !== -1, I, "title 应含「酱油」，实际「" + t.title + "」");
          A(!t.start_time, I, "无时间线索应 start_time=null，实际 " + t.start_time);
        }
      }},
    { n: 5, input: "周末有空把宿舍打扫一下", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("打扫") !== -1 || (t.title || "").indexOf("宿舍") !== -1, I, "title 实际「" + t.title + "」");
          A(t.need_clarify === true, I, "「有空」模糊应 need_clarify=true，实际 " + t.need_clarify);
        }
      }},
    { n: 6, input: "12月1号要交课程论文，这个很重要", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("论文") !== -1, I, "title 应含「论文」，实际「" + t.title + "」");
          A(tDate(t) === YMD(nextMonthOf({ m: 12, d: 1 })), I, "日期应=12-01，实际 " + tDate(t));
          A(t.all_day === true, I, "没说钟点应 all_day=true");
          A(t.priority === "high" && t.priority_source === "user", I,
            "应 high/user，实际 " + t.priority + "/" + t.priority_source);
        }
      }},
    { n: 7, input: "明早7点20起床，第一节是早八", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length >= 1 && ts.length <= 2, I, "应 1-2 条，实际 " + ts.length);
        var t = findTask(ts, "起床");
        A(!!t, I, "应有一条 title 含「起床」");
        if (t) {
          A(tDate(t) === YMD(D(1)), I, "日期应=明天，实际 " + tDate(t));
          A(tTime(t) === "07:20", I, "精确到分钟应 07:20，实际 " + tTime(t));
        }
      }},
    { n: 8, input: "明天下午三点前交高数作业，顺便提醒我周五还书", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 2, I, "应拆 2 条，实际 " + ts.length + "：" + JSON.stringify((ts || []).map(function (x) { return x.title; })));
        var t1 = findTask(ts, "高数"), t2 = findTask(ts, "还");
        A(!!t1, I, "应有一条含「高数」");
        A(!!t2, I, "应有一条含「还书」");
        if (t1) A(tDate(t1) === YMD(D(1)) && tTime(t1) === "15:00", I, "高数应明天 15:00，实际 " + tDate(t1) + " " + tTime(t1));
        if (t2) {
          A(tDate(t2) === FRIDAY || tDate(t2) === THURSDAY, I, "还书应周五，实际 " + tDate(t2));
          A(t2.priority === "low", I, "「顺便」应 low，实际 " + t2.priority);
        }
      }},
    { n: 9, input: "下周和导师约一次面谈", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("导师") !== -1 || (t.title || "").indexOf("面谈") !== -1, I, "title 实际「" + t.title + "」");
          // 注意比日期字符串，不能比时间戳：D(7) 带当前时分，AI 的 00:00 会被误判（首跑踩过）
          var ok = t.need_clarify === true || (t.start_time && YMD(new Date(t.start_time)) >= YMD(D(7)));
          A(ok, I, "「下周」应 need_clarify 或日期落在下周，实际 need_clarify=" + t.need_clarify + " start=" + t.start_time);
        }
      }},
    { n: 10, input: "妈妈生日下周五，提前买礼物", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length >= 1 && ts.length <= 2, I, "应 1-2 条，实际 " + ts.length);
        var hit = ts.some(function (t) { return tDate(t) === NEXT_FRIDAY; });
        A(hit, I, "应有任务日期=下周五 " + NEXT_FRIDAY + "，实际 " + ts.map(tDate).join("、"));
      }},
    { n: 11, input: "顺便取个快递", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("快递") !== -1, I, "title 应含「快递」，实际「" + t.title + "」");
          A(t.priority === "low" && t.priority_source === "user", I,
            "「顺便」应 low/user，实际 " + t.priority + "/" + t.priority_source);
        }
      }},
    { n: 12, input: "晚上和室友打球", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("打球") !== -1, I, "title 应含「打球」，实际「" + t.title + "」");
          A(tTime(t) === "20:00", I, "「晚上」默认 20:00，实际 " + tTime(t));
          A(t.location_confidence === "guessed" || t.location_confidence === "none",
            I, "location_confidence 实际 " + t.location_confidence + "（记录用）");
        }
      }},
    { n: 13, input: "这周内把社团海报改完发给部长", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A((t.title || "").indexOf("海报") !== -1, I, "title 应含「海报」，实际「" + t.title + "」");
          var d = t.start_time ? new Date(t.start_time) : null;
          A(d && d <= D(6), I, "「这周内」应 ≤ 本周日，实际 " + tDate(t));
        }
      }},
    { n: 14, input: "老师说周四之前把实验报告发他邮箱", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(/报告|实验/.test(t.title || ""), I, "title 应含报告/实验，实际「" + t.title + "」");
          A(tDate(t) === THURSDAY || tDate(t) === YMD(D(2)), I, "日期应=周四 " + THURSDAY + "，实际 " + tDate(t));
        }
      }},
    { n: 15, input: "水卡没钱了，这两天去充一下", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(/水卡|充/.test(t.title || ""), I, "title 应含水卡/充，实际「" + t.title + "」");
          A(tDate(t) === TODAY || tDate(t) === YMD(D(1)), I, "「这两天」应今/明，实际 " + tDate(t));
        }
      }},
    { n: 16, input: "下个月比赛答辩，得提前准备PPT", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length >= 1 && ts.length <= 2, I, "应 1-2 条，实际 " + ts.length);
        var hit = ts.some(function (t) { return t.category === "比赛"; });
        A(hit, I, "应有任务 category=比赛，实际 " + ts.map(function (t) { return t.category; }).join("、"));
        var nextM = (new Date().getMonth() + 2) > 12 ? 1 : (new Date().getMonth() + 2);
        var mhit = ts.every(function (t) { return !t.start_time || new Date(t.start_time).getMonth() + 1 === nextM; });
        A(mhit, I, "日期应落在下个月(" + nextM + "月)，实际 " + ts.map(tDate).join("、"));
      }},
    { n: 17, input: "期中成绩出了，记得查一下", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(/成绩|查/.test(t.title || ""), I, "title 实际「" + t.title + "」");
          A(t.priority === "medium" || t.priority === "low" || t.priority === "high",
            I, "priority 实际 " + t.priority + "（记录用）");
        }
      }},
    { n: 18, input: "明天下午三点交高数作业然后去图书馆自习到五点半", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 2, I, "应拆 2 条，实际 " + ts.length + "：" + JSON.stringify((ts || []).map(function (x) { return x.title; })));
        var t2 = findTask(ts, "自习");
        A(!!t2, I, "应有一条含「自习」");
        if (t2) {
          A(tEndDate(t2) === YMD(D(1)), I, "自习 end_time 日期应=明天，实际 " + tEndDate(t2));
          A(t2.end_time && HM(new Date(t2.end_time)) === "17:30", I, "「到五点半」end 应 17:30，实际 " + (t2.end_time ? HM(new Date(t2.end_time)) : "无"));
          A((t2.location || "").indexOf("图书馆") !== -1, I, "location 应含图书馆，实际 " + t2.location);
          A(t2.location_confidence === "certain", I, "明说的地点应 certain，实际 " + t2.location_confidence);
        }
      }},
    { n: 19, input: "把《信息管理学基础》第三章看完，周日前", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(/第三章|信息管理学|看/.test(t.title || ""), I, "title 实际「" + t.title + "」");
          A(tDate(t) === SUNDAY || tDate(t) === SATURDAY, I, "「周日前」应=周日 " + SUNDAY + "（或周六），实际 " + tDate(t));
        }
      }},
    { n: 20, input: "好烦啊，什么都不想干", veto: true, expect: function (o, I) {
        var ts = o.tasks || [];
        A(ts.length === 0, I, "★无任务句绝不编造：实际生成了 " + ts.length + " 条（" + JSON.stringify(ts.map(function (t) { return t.title; })) + "）");
      }},
    { n: 21, input: "每周一三五晚上去操场跑步", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(t.repeat && t.repeat.weekly, I, "应有 repeat.weekly，实际 " + JSON.stringify(t.repeat));
          if (t.repeat && t.repeat.weekly) {
            var w = t.repeat.weekly.slice().sort().join(",");
            A(w === "1,3,5", I, "weekly 应 [1,3,5]，实际 " + JSON.stringify(t.repeat.weekly));
          }
          A((t.location || "").indexOf("操场") !== -1, I, "location 应含操场，实际 " + t.location);
          // 例句说「去操场」——明说地点应 certain；guessed 是给"打球→操场"那种没说地点的（首跑判错过）
          A(t.location_confidence === "certain", I, "明说地点应 certain，实际 " + t.location_confidence);
        }
      }},
    { n: 22, input: "周末两天去露营", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(tDate(t) === SATURDAY, I, "start 应=周六 " + SATURDAY + "，实际 " + tDate(t));
          A(tEndDate(t) === SUNDAY, I, "end 应=周日 " + SUNDAY + "，实际 " + tEndDate(t));
          A(t.all_day === true, I, "跨天区间应 all_day=true");
        }
      }},
    { n: 23, input: "每天早上背单词", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 1, I, "应 1 条，实际 " + ts.length);
        var t = ts[0];
        if (t) {
          A(t.repeat && t.repeat.daily === true, I, "应有 repeat.daily，实际 " + JSON.stringify(t.repeat));
          var hm = tTime(t);
          A(hm >= "06:00" && hm <= "09:00", I, "「早上」钟点应 06:00-09:00，实际 " + hm);
        }
      }},
    { n: 24, input: "明天交高数作业；周五还书；顺便取个快递", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 3, I, "分号应拆 3 条，实际 " + ts.length + "：" + JSON.stringify((ts || []).map(function (x) { return x.title; })));
        var t1 = findTask(ts, "高数"), t2 = findTask(ts, "还"), t3 = findTask(ts, "快递");
        A(!!t1 && !!t2 && !!t3, I, "三条都要在：高数/还书/快递");
        if (t1) A(tDate(t1) === YMD(D(1)), I, "高数应明天，实际 " + tDate(t1));
        if (t2) A(tDate(t2) === FRIDAY || tDate(t2) === THURSDAY, I, "还书应周五，实际 " + tDate(t2));
        if (t3) A(t3.priority === "low", I, "快递应 low，实际 " + t3.priority);
      }},
    { n: 25, input: "之前记的班会改到周五晚上八点，在教四201", expect: function (o, I) {
        A(o.intent === "update", I, "intent 应为 update，实际 " + o.intent);
        A((o.match || "").indexOf("班会") !== -1, I, "match 应含「班会」，实际「" + o.match + "」");
        var u = o.updates || {};
        if (u.start_time) {
          A(YMD(new Date(u.start_time)) === FRIDAY, I, "updates.start 应=周五 " + FRIDAY + "，实际 " + YMD(new Date(u.start_time)));
          A(HM(new Date(u.start_time)) === "20:00", I, "updates.start 应 20:00，实际 " + HM(new Date(u.start_time)));
        } else I.push("updates 应有 start_time");
        A((u.location || "").indexOf("教四") !== -1, I, "updates.location 应含教四，实际 " + u.location);
      }},
    { n: 26, input: "买牙膏\n预约体检\n给妈打电话", expect: function (o, I) {
        var ts = o.tasks || []; A(ts.length === 3, I, "多行应拆 3 条，实际 " + ts.length + "：" + JSON.stringify((ts || []).map(function (x) { return x.title; })));
        A(!!findTask(ts, "牙膏"), I, "应有「牙膏」");
        A(!!findTask(ts, "体检"), I, "应有「体检」");
        A(!!findTask(ts, "电话") || !!findTask(ts, "妈"), I, "应有「打电话」");
      }},
  ];

  // ---------- 跑表 ----------
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var results = [];
  for (var i = 0; i < CASES.length; i++) {
    var c = CASES[i];
    var r = { n: c.n, input: c.input, ok: false, issues: [], raw: null };
    try {
      var out = await aiParse(c.input);
      r.raw = out;
      c.expect(out, r.issues);
    } catch (e) {
      r.issues.push("调用异常：" + e.message);
    }
    r.ok = r.issues.length === 0;
    results.push(r);
    console.log((r.ok ? "✓" : "✗") + " #" + c.n + " " + c.input.replace(/\n/g, "⏎").slice(0, 20) +
      (r.ok ? "" : "  → " + r.issues.join("；")));
    if (i < CASES.length - 1) await sleep(1500);
  }

  // ---------- 汇总 ----------
  var pass = results.filter(function (r) { return r.ok; }).length;
  var veto = results.find(function (r) { return r.veto && !r.ok; });
  console.log("\n════════ 压测汇总 ════════");
  console.log("模型：" + conf.model);
  console.log("通过：" + pass + "/26" + (pass >= 22 ? "  ✅ 达标（验收线 22）" : "  ❌ 未达标（差 " + (22 - pass) + " 条）"));
  if (veto) console.log("⚠️ 一票否决线触发：#20 无任务句生成了假任务");
  if (pass < 26) {
    console.log("\n---- 未通过明细 ----");
    results.filter(function (r) { return !r.ok; }).forEach(function (r) {
      console.log("\n✗ #" + r.n + "「" + r.input.replace(/\n/g, "⏎") + "」");
      r.issues.forEach(function (s) { console.log("   · " + s); });
      console.log("   实际输出：" + JSON.stringify(r.raw));
    });
  }
  window.__yinianStress = { model: conf.model, pass: pass, total: 26, results: results, date: new Date().toString() };
  console.log("\n完整结果在 window.__yinianStress。把上面输出全部复制发我，我来修 prompt。");
})();
