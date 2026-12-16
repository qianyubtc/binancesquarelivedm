/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const http = require('node:http');
const https = require('node:https');
function createDirectTransport() {
  const options = { keepAlive: true, maxSockets: 6, maxFreeSockets: 2, autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 250 };
  const agents = { 'http:': new http.Agent(options), 'https:': new https.Agent(options) };
  return {
    request({ url, method }) {
      // The API client validates the first-party origin and HTTPS before this
      // adapter runs. Node follows no redirects and uses no system proxy/cookies.
      const target = new URL(url);
      const transport = target.protocol === 'https:' ? https : http;
      return transport.request(target, { method, agent: agents[target.protocol], autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 250, rejectUnauthorized: true });
    },
    close() { Object.values(agents).forEach(agent => agent.destroy()); }
  };
}
module.exports = { createDirectTransport };
