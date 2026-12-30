const healthEl = document.querySelector('#health');
const checkButton = document.querySelector('#check');

async function checkHealth() {
  healthEl.dataset.state = 'loading';
  healthEl.textContent = '正在检查 /healthz ...';

  try {
    const response = await fetch('/healthz');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    if (data.status !== 'ok') {
      throw new Error(`status=${data.status}`);
    }
    healthEl.dataset.state = 'ok';
    healthEl.textContent = '服务正常：/healthz 返回 ok';
  } catch (error) {
    healthEl.dataset.state = 'error';
    healthEl.textContent = `服务不可用：${error.message}`;
  }
}

checkButton.addEventListener('click', checkHealth);
checkHealth();
