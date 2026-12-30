import { StatementError, type Table } from './bankStatement';
import { readStatementFile } from './statementFile';

const MAX_FILE_BYTES = 10_000_000;
let abandon: (() => void) | undefined;

/** Reads a chosen file, asking for its password if it has one. Null when another file replaced it. */
export async function openStatement(file: File, kind: 'bank' | 'investments', error: HTMLElement): Promise<Table[] | null> {
  abandon?.();
  if (file.size > MAX_FILE_BYTES) {
    throw new StatementError('This file is too large. Download a shorter date range and try again.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const form = document.getElementById('password-form') as HTMLFormElement;
  const input = document.getElementById('statement-password') as HTMLInputElement;
  let password: string | undefined;
  for (;;) {
    try {
      const tables = await readStatementFile(bytes, password, kind);
      form.hidden = true;
      return tables;
    } catch (problem) {
      if (!(problem instanceof StatementError && problem.needsPassword)) {
        form.hidden = true;
        throw problem;
      }
      error.textContent = problem.message;
    }
    input.value = '';
    form.hidden = false;
    input.focus();
    const typed = await new Promise<string | null>((resolve) => {
      abandon = () => resolve(null);
      form.onsubmit = (event) => {
        event.preventDefault();
        resolve(input.value);
      };
    });
    input.value = '';
    abandon = undefined;
    if (typed === null) return null;
    password = typed;
    error.textContent = '';
  }
}
