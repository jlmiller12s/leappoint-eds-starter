/*
 * AI Chat Block
 * Minimal chat widget that calls a local proxy: /api/chat
 */

export default function decorate(block) {
  const container = document.createElement('div');
  container.className = 'ai-chat-widget';

  container.innerHTML = `
    <button class="ai-chat-toggle" aria-label="Open AI chat">💬</button>
    <div class="ai-chat-panel" aria-live="polite">
      <div class="ai-chat-header">
        <strong>AI Assistant</strong>
        <button class="ai-chat-close" aria-label="Close">✕</button>
      </div>
      <div class="ai-chat-messages" role="log"></div>
      <form class="ai-chat-input" autocomplete="off">
        <input name="prompt" type="text" placeholder="Ask anything about this site..." aria-label="Message" required />
        <button type="submit" class="button primary">Send</button>
      </form>
      <div class="ai-chat-hint">Powered by OpenAI • Key loaded from .env (local only)</div>
    </div>
  `;

  block.replaceChildren(container);

  const panel = container.querySelector('.ai-chat-panel');
  const toggle = container.querySelector('.ai-chat-toggle');
  const closeBtn = container.querySelector('.ai-chat-close');
  const form = container.querySelector('.ai-chat-input');
  const input = form.querySelector('input[name="prompt"]');
  const log = container.querySelector('.ai-chat-messages');

  const messages = [];

  function appendMessage(role, text) {
    const item = document.createElement('div');
    item.className = `msg msg-${role}`;
    item.innerHTML = `<div class="msg-bubble"><div class="msg-text"></div></div>`;
    item.querySelector('.msg-text').textContent = text;
    log.appendChild(item);
    log.scrollTop = log.scrollHeight;
  }

  function setBusy(isBusy) {
    input.disabled = isBusy;
    form.querySelector('button[type="submit"]').disabled = isBusy;
  }

  toggle.addEventListener('click', () => {
    panel.classList.add('open');
    input.focus();
  });
  closeBtn.addEventListener('click', () => panel.classList.remove('open'));

  async function callChatAPI(payload) {
    // Try same-origin first (works with scripts/serve.mjs on 5173)
    const tryEndpoints = [
      '/api/chat',
      // Fallback for when the site is served by AEM CLI on :3000
      'http://localhost:5173/api/chat',
    ];

    let lastError;
    for (const ep of tryEndpoints) {
      try {
        const resp = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          mode: ep.startsWith('http') ? 'cors' : 'same-origin',
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('Failed to reach chat API');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const prompt = input.value.trim();
    if (!prompt) return;
    input.value = '';
    appendMessage('user', prompt);

    setBusy(true);
    try {
      const data = await callChatAPI({ messages, prompt });
      const reply = (data && data.reply) ? String(data.reply).trim() : 'Sorry, I could not generate a response.';
      messages.push({ role: 'user', content: prompt });
      messages.push({ role: 'assistant', content: reply });
      appendMessage('assistant', reply);
    } catch (err) {
      appendMessage('assistant', 'Error: ' + (err?.message || 'Unknown error'));
    } finally {
      setBusy(false);
    }
  });
}


