/* Scout UI mock: service worker. Keeps the toolbar badge in step with what the page reports.
   No network calls. */
var COLORS = { look: '#F5A524', serious: '#D9480F', stop: '#B42318' };
var statusByTab = {};

chrome.runtime.onMessage.addListener(function (msg, sender, reply) {
  if (!msg || msg.type !== 'scout:status' || !sender.tab) return;
  var st = msg.status || {}, tabId = sender.tab.id;
  statusByTab[tabId] = st;
  var text = st.level === 'ok' || !st.level ? '' : (st.count ? String(st.count) : '!');
  chrome.action.setBadgeText({ tabId: tabId, text: text });
  if (COLORS[st.level]) chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: COLORS[st.level] });
  if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ tabId: tabId, color: st.level === 'look' ? '#1F2933' : '#FFFFFF' });
  reply(true);
});

chrome.tabs.onRemoved.addListener(function (tabId) { delete statusByTab[tabId]; });
