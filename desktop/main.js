/* ============================================================
 * 速记 · Electron 双窗口壳（数智马拉松 第 8 步 / v4.3）
 *
 * 形态定稿：一个 exe 里装两个窗口，一体交付
 *   ① 主应用窗口 mainWin —— 普通有框窗（1100×780），就是"完整网页"，
 *      任务栏可点、可最小化。最小化时 → 悬浮小窗自动弹出，继续用。
 *   ② 悬浮小窗 miniWin —— 无边框 / 永远置顶 / 可拖动 / 平时收小条、
 *      点开速记面板。就是原来的悬浮壳，现在作为主窗口的"分身"。
 *
 * 生命周期（v4.3 定稿）：
 *   主窗口 ✕ / 最小化 → 主窗口消失（✕ 是真关，任务栏不再占位），
 *   应用只以悬浮小窗形式存活；
 *   双击小窗任意处 → 完整主窗口重新弹出（已开着就置顶+聚焦）；
 *   小窗 ✕ = 唯一真退出（sj:quit → app.quit()）。
 *
 * 两窗共用同一默认会话 → 登录态 / localStorage 天然共享，数据自动同步。
 *
 * 关键约束：必须 loadURL 加载"已发布的远程域名"。
 *   云登录 / 云数据库的 publishableKey 只在该发布 Origin 下生效，
 *   loadFile 打开本地 index.html 会连不上云。换地址改 REMOTE_URL 即可。
 * ============================================================ */
const { app, BrowserWindow, ipcMain, screen, globalShortcut, session, Menu } = require('electron');
const path = require('path');

// 去掉 Electron 默认菜单（File/Edit/View…），打包后的窗口不应带它
Menu.setApplicationMenu(null);

// 要放进壳里的网页地址 = 你已经发布上线的那个
const REMOTE_URL = 'https://quick-todo-61004.app.workbuddy.host/?sharecode=ADQEQXE5LT';

// 悬浮小窗两种形态的几何：收起 = 贴边小条；展开 = 速记面板
const SIZE = {
  collapsed: { w: 300, h: 134 },  // 贴边小条(44) + 3 行列表(90)；列表内部可滚更多
  expanded:  { w: 400, h: 560 }    // 速记面板：输入 + 最近待办 + 确认/追问
};
const EDGE = { right: 16, top: 110 };   // 小窗初始位置：距屏幕右缘 16px、距顶 110px（可调）

let mainWin = null;    // 主应用窗口
let miniWin = null;    // 悬浮小窗
let miniState = 'collapsed';   // 主进程是"小窗大小"的唯一事实源
let isQuitting = false;        // 真退出标志：小窗 ✕（sj:quit）退出前置 true，closed 里据此跳过保活建窗

// 小窗初始几何（贴右缘）。拖动后由 applyMiniState 记住用户拖到的坐标。
function miniGeometry(sizeKey) {
  const wa = screen.getPrimaryDisplay().workArea;
  const s = SIZE[sizeKey];
  return {
    x: wa.x + wa.width - s.w - EDGE.right,
    y: wa.y + EDGE.top,
    width: s.w,
    height: s.h
  };
}

// 应用小窗当前状态：改窗口大小，并通知渲染层切"小条 / 面板"显示。
// 位置规则：初始在屏幕右缘；用户拖动过后记住拖到的位置（左上角锚定），
// 只改宽高、不换坐标——拖走过的小窗切换收/展时不会"弹回右缘"。
function applyMiniState() {
  if (!miniWin || miniWin.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const s = SIZE[miniState];
  let b = miniWin.getBounds();
  let x = b.x, y = b.y;
  if (x + s.w > wa.x + wa.width) x = wa.x + wa.width - s.w;   // 展开后顶出右缘就左移补回
  if (x < wa.x) x = wa.x;
  if (y + s.h > wa.y + wa.height) y = wa.y + wa.height - s.h;
  if (y < wa.y) y = wa.y;
  miniWin.setBounds({ x, y, width: s.w, height: s.h }, true);
  try { miniWin.webContents.send('sj:state', miniState); } catch (e) {}
  if (miniState === 'expanded') miniWin.focus();
}

function setMiniState(next) {
  if (miniState === next) return;
  miniState = next;
  applyMiniState();
}

// ============ 主应用窗口（完整网页） ============
function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1100,
    height: 780,
    minWidth: 720,
    minHeight: 480,
    title: '一念',
    show: false,
    webPreferences: {
      // 主窗口用另一个 preload，只暴露"唤起小窗"这个直连动作
      preload: path.join(__dirname, 'preload-main.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWin.once('ready-to-show', () => { mainWin.show(); mainWin.focus(); });
  mainWin.loadURL(REMOTE_URL);

  // 核心交互：主窗口一最小化 → 悬浮小窗自动现身（没建就建，藏了就显示）
  mainWin.on('minimize', () => {
    if (!miniWin || miniWin.isDestroyed()) {
      createMiniWindow();
    } else if (!miniWin.isVisible()) {
      miniWin.showInactive();       // 不抢焦点地显示
    } else {
      miniWin.focus();
    }
  });

  // ✕ = 真关（v4.3）：主窗口彻底消失、任务栏不再占位，应用只以悬浮小窗存活；
  // 双击小窗（sj:open-main → openMainWindow）可再完整弹出主窗口。
  // 真退出只有小窗 ✕（sj:quit → app.quit()）。
  mainWin.on('closed', () => {
    mainWin = null;
    if (isQuitting) return;             // 小窗 ✕ 发起的真退出：别在退出路上再建窗口
    if (!miniWin || miniWin.isDestroyed()) {
      createMiniWindow();                // 小窗被撤过 → 重新建一个让应用活下来
    } else if (!miniWin.isVisible()) {
      miniWin.showInactive();            // 小窗藏了 → 不抢焦点地露出来
    }
  });
}

// ============ 悬浮小窗（可拖动的速记分身） ============
function createMiniWindow() {
  if (miniWin && !miniWin.isDestroyed()) return;
  miniWin = new BrowserWindow({
    ...miniGeometry('collapsed'),
    frame: false,          // 无边框
    transparent: true,     // 透明底 → 网页里的圆角卡片四角透明，浮起来更干净
    hasShadow: false,
    alwaysOnTop: true,     // 永远置顶
    resizable: false,
    skipTaskbar: true,     // 不占任务栏，纯悬浮小部件
    show: false,           // 不自动弹，由"最小化 / 快捷键 / 按钮"控制现身
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // 置顶层级拉到最高（压过普通窗口）
  miniWin.setAlwaysOnTop(true, 'screen-saver');
  miniWin.once('ready-to-show', () => { applyMiniState(); });
  miniWin.loadURL(REMOTE_URL);
  // 小窗被关闭：只清空引用。退出统一由 sj:quit → app.quit() 负责
  miniWin.on('closed', () => { miniWin = null; });
}

// 唤起/收起小窗：没建→建出来；在显示→收起；藏了→再显示
function toggleMini() {
  if (!miniWin || miniWin.isDestroyed()) { createMiniWindow(); return; }
  if (miniWin.isVisible()) {
    miniWin.hide();
  } else {
    miniWin.show();
    miniWin.focus();
  }
}

// 双击小窗 → 唤出完整主窗口（v4.3）：还开着就置顶聚焦，关了就重建
function openMainWindow() {
  if (mainWin && !mainWin.isDestroyed()) { mainWin.show(); mainWin.focus(); return; }
  createMainWindow();
}

// ============ 渲染层 ↔ 主进程 IPC ============
// 小窗（window.sj）
ipcMain.on('sj:expand',    () => setMiniState('expanded'));
ipcMain.on('sj:collapse',  () => setMiniState('collapsed'));
ipcMain.on('sj:open-main', openMainWindow);
// ✕ = 真退出（本应用唯一出口）：先置标志再退出，closed 处理器据此跳过"保活建窗"
ipcMain.on('sj:quit', () => { isQuitting = true; app.quit(); });
// 展开态高度跟随内容（渲染层 measureShellHeight 上报）。
// 修复：只改高度，沿用当前 x/y（拖过的坐标），不再用 geometry() 把位置弹回右缘。
ipcMain.on('sj:resize', (e, h) => {
  if (!miniWin || miniWin.isDestroyed() || miniState !== 'expanded') return;
  var n = Math.max(200, Math.min(560, Math.round(h)));
  var b = miniWin.getBounds();
  try { miniWin.setBounds({ x: b.x, y: b.y, width: SIZE.expanded.w, height: n }, true); }
  catch (err) {}
});

// 主窗口（window.app）：一键唤起/收起小窗
ipcMain.on('app:toggle-mini', toggleMini);

// ============ 启动 + 唤起入口 ============
// ① 全局快捷键 Ctrl+Shift+X：任何地方按 → 唤起/收起小窗
// ② suji:// 自定义协议：网页"唤起小窗"按钮 → 拉起/唤醒本程序
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();   // 已有实例在跑，重复进程直接退
} else {
  app.on('second-instance', (_e, argv) => {
    if (argv.some((a) => a.startsWith('suji://'))) {
      toggleMini();
    } else {
      openMainWindow();   // 普通二次启动 → 唤回主窗口（v4.3：主窗已关过则重建）
    }
  });
  app.on('open-url', (e, url) => {          // macOS 侧等价入口，保持一致
    e.preventDefault();
    if (url.startsWith('suji://')) toggleMini();
  });

  app.whenReady().then(() => {
    app.setAsDefaultProtocolClient('suji');   // 向系统注册 suji://，网页按钮才能拉起本程序
    // 禁用远程页面缓存（修复：重新发布后 exe 仍显示旧页的问题）：
    // ① 清掉上次启动留下的磁盘缓存；② 对应用域响应注入 no-store，之后每次请求都走网络。
    // 头拦截必须在首次 loadURL 之前注册；建窗统一放到缓存清完的 then 里，避免读旧缓存。
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const headers = Object.assign({}, details.responseHeaders);
      if (details.url.indexOf('app.workbuddy.host') !== -1) {
        headers['cache-control'] = ['no-store'];
      }
      callback({ responseHeaders: headers });
    });
    session.defaultSession.clearCache().catch(() => {}).then(() => {
      createMainWindow();                       // 先起主窗口
      createMiniWindow();                       // 小窗预建好（隐藏），最小化时立刻能弹
    });
    globalShortcut.register('CommandOrControl+Shift+X', toggleMini);
    // 微调循环用：重新发布后按 Ctrl+Shift+R 立刻加载线上最新页面，不用重启 exe
    globalShortcut.register('CommandOrControl+Shift+R', () => {
      [mainWin, miniWin].forEach((w) => {
        if (w && !w.isDestroyed()) {
          if (w === miniWin && !w.isVisible()) w.show();   // 小窗藏了就先露出来再刷
          w.webContents.reload();
        }
      });
    });
    // 首次启动就是被网页按钮（suji://）拉起来的 → 直接让小窗现身
    if (process.argv.some((a) => a.startsWith('suji://'))) toggleMini();
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('activate', () => {
    if (!mainWin || mainWin.isDestroyed()) createMainWindow();
  });
}
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
