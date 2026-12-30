export interface BankGuide {
  id: string;
  name: string;
  steps: readonly string[];
}

// Taken from each bank's own help pages. "other" works anywhere.
export const BANK_GUIDES: readonly BankGuide[] = [
  {
    id: 'revolut',
    name: 'Revolut',
    steps: [
      'Open the Revolut app and go to Home.',
      'Below your balance, tap Accounts and choose your currency account.',
      'Tap More (…), then Statement.',
      'Pick your dates, choose Excel or PDF, and tap Generate.',
    ],
  },
  {
    id: 'boi',
    name: 'Bank of Ireland',
    steps: [
      'For a PDF, download an eStatement from the app or 365 online, and choose it here.',
      'For the newest transactions, log in to 365 online in a web browser and open your account.',
      'Go to the bottom of your transactions and choose Export transaction history.',
      'Save the CSV file.',
    ],
  },
  {
    id: 'aib',
    name: 'AIB',
    steps: [
      'Log in to AIB Internet Banking in a web browser.',
      'In the Accounts menu, choose Historical Transactions.',
      'Choose your account and the dates you want.',
      'Export the list as a CSV file.',
    ],
  },
  {
    id: 'other',
    name: 'Another bank',
    steps: [
      'Open your account in your bank’s app or website.',
      'Look for Export, Download or Statement. If the app does not have it, try the website.',
      'Pick your dates.',
      'Choose PDF, CSV, Excel or OFX (sometimes called Money or QFX). CSV or Excel is the most exact.',
    ],
  },
];
