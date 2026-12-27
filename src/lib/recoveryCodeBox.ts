/** Shows a new recovery code in the page's RecoveryCodeBox. */
export function showRecoveryCode(code: string): void {
  const box = document.querySelector<HTMLElement>('#recovery-box');
  const value = document.querySelector<HTMLElement>('#recovery-value');
  const copy = document.querySelector<HTMLButtonElement>('#recovery-copy');
  const status = document.querySelector<HTMLElement>('#recovery-copy-status');
  if (!box || !value || !copy || !status) throw new Error('The recovery code box is missing.');

  value.textContent = code;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      status.textContent = 'Copied. Paste it somewhere safe before you leave this page.';
    } catch {
      status.textContent = 'Copying did not work. Select the code and copy it yourself.';
    }
  };
  box.hidden = false;
  box.focus();
}
