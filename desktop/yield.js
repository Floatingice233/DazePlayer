'use strict';

/**
 * 判断当前是否有「其他播放器」在播放。
 * 只看两类可靠信号：
 * 1) 常见音乐播放器的 WASAPI 活动音频会话；
 * 2) 浏览器的 SMTC 媒体会话处于 Playing，且浏览器本身确实有活动音频会话。
 * 微信/QQ 等聊天软件、系统提示音、未知后台应用一律忽略，避免误暂停。
 */

const BROWSER_PROCESS_RE = /^(chrome|msedge|microsoftedge|firefox|brave|opera|vivaldi|arc|iexplore|chromium)/i;
const BROWSER_APP_RE = /(chrome|msedge|microsoftedge|firefox|brave|opera|vivaldi|arc|iexplore|chromium)/i;
const PLAYER_PROCESS_RE = /^(cloudmusic|qqmusic|kugou|kugoumusic|kwmusic|kuwo|migu|spotify|foobar2000|potplayer|potplayer64|potplayermini|potplayermini64|vlc|wmplayer|musicbee|aimp|itunes|applemusic|sodamusic|lxmusic|lx-music-desktop|listen1|yesplaymusic|dopamine|mpc-hc|mpc-hc64|mpc-be|mpc-be64|kmplayer|gom|winamp|clementine|strawberry|audacious|music\.ui|microsoft\.media\.player)/i;
const NOTIFY_ONLY_APPS = new Set([
  'wechat', 'weixin', 'wechatappex', 'wechatapp', 'wecom', 'wxwork',
  'qq', 'tim', 'dingtalk', 'feishu', 'lark', 'telegram', 'discord',
  'slack', 'ms-teams', 'teams', 'skype',
]);

function isOwnMediaApp(appId) {
  return /tingmuni/i.test(String(appId || ''));
}

function isOwnAudioName(name) {
  return /^(tingmuni|electron)$/i.test(String(name || ''));
}

function classifyMediaSessions(sessions, audioRaw) {
  const list = Array.isArray(sessions) ? sessions : [];
  const smtcApps = [];
  for (const s of list) {
    if (!isOwnMediaApp(s?.app) && String(s?.status || '') === 'Playing') smtcApps.push(String(s.app || ''));
  }

  const audioApps = [];
  if (typeof audioRaw === 'string' && audioRaw) {
    for (const part of audioRaw.split(';')) {
      const [name, , state, kind] = part.split('|');
      const lower = String(name || '').toLowerCase();
      if (state === '1' && kind !== 'sys' && !isOwnAudioName(name) && !NOTIFY_ONLY_APPS.has(lower)) {
        audioApps.push(String(name || ''));
      }
    }
  }

  const browserAudio = audioApps.some((name) => BROWSER_PROCESS_RE.test(name));
  const playerAudio = audioApps.some((name) => PLAYER_PROCESS_RE.test(name));

  // 浏览器：只有 SMTC 正在播放且确实有音频会话才算，过滤掉残留的媒体会话。
  const browserPlaying = smtcApps.some((app) => BROWSER_APP_RE.test(app)) && browserAudio;
  return {
    externalSm: browserPlaying,
    externalAudio: playerAudio,
    smtcApps,
    audioApps,
  };
}

module.exports = { classifyMediaSessions, isOwnMediaApp, isOwnAudioName, NOTIFY_ONLY_APPS };
