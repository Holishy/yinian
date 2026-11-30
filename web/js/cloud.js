/* ============================================================
 * cloud.js —— 云端客户端初始化
 * 这三个值是公开配置（publicConfig），可以放在前端代码里：
 * 真正的密钥都在服务端，前端拿不到、也不需要
 * ============================================================ */

var CLOUD_CONFIG = {
  endpoint: "https://quick-todo-61004.app.workbuddy.host",
  oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
  publishableKey: "wbpk_mpX6YbCR0CygSBTuBVTSZn_fbU5dTYIgaLzCu2cUqJ02c0s9Do9T7Xw"
};

var _cloudClient = null;

// 拿到全局唯一的云端客户端（WorkBuddyCloud 全局变量来自 index.html 里的 CDN script）
// 登录、数据库、以后加语音都复用这同一个实例
function getCloud() {
  if (!_cloudClient) {
    _cloudClient = WorkBuddyCloud.createWorkBuddyCloud(CLOUD_CONFIG);
  }
  return _cloudClient;
}
