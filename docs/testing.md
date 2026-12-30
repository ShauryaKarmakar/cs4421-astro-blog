# Testing UniBudget

## Start a safe copy

```powershell
npm ci
npm run test:app
```

This builds the app and runs it at http://localhost:4400 with an empty database made
only for this test. It ignores any database settings on the computer and in `.env`, so
it cannot reach the live site. Ctrl+C stops it and deletes the data.

After several wrong passwords the app blocks more tries for a while. Restart the
copy to clear that.

## Automatic browser tests

```powershell
npx playwright install chromium
npm run test:browser
```

These open the app in a real browser with the same throwaway database, and run on GitHub
for every change. They cover login, transactions, PDF imports, investments, privacy
between two people, and phone widths. The PDFs in `e2e/fixtures` hold invented data and
are made by `make.py`.

## Rules

- Test only this copy. Do not test on the live site: it has real users.
- Use invented names, emails and passwords. Never use a real bank statement.
- Report problems. Do not fix them on the branch being tested.

## What to check on every branch

1. Register, log out, log in, and reset a password with the recovery code.
2. Without logging in, open `/dashboard`, `/transactions`, `/budgets`, `/investments`
   and `/account`. Each must send you to the login page.
3. Add, edit, search, filter, download and delete transactions. Check the totals by hand.
4. Set a monthly budget, then go over it.
5. Import a CSV and a PDF statement, import the same file again, then undo.
6. Add an investment, update it on another date, import a statement, delete it.
7. As a second user, check that nothing of the first user's is visible, and that
   requests using the first user's ids get a 404.
8. Repeat the main steps at 375 pixels wide. Nothing may scroll sideways.
9. Look for errors in the browser console.

Then test whatever the branch changes, including empty, very long and wrong input.

## Reporting a problem

State the branch and commit, the exact steps, what you expected, what happened, and a
screenshot. Grade it **blocker** (wrong money, lost data, or another person's data),
**major** (a feature does not work) or **minor**.
