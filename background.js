chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["swirl.js"] });
  } catch (e) {
    // Chrome blocks injection on the Web Store and chrome:// pages
    chrome.windows.create({ url: "zen.html", type: "popup", state: "fullscreen" });
  }
});

// fetched here so that a website's security rules cannot block the picture
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg !== 'avatar') return;
  fetch('https://github.com/apoorvarshneya.png?size=96')
    .then(r => { if (!r.ok) throw 0; return r.blob(); })
    .then(b => { const f = new FileReader(); f.onload = () => reply(f.result); f.readAsDataURL(b); })
    .catch(() => reply(null));
  return true;
});
