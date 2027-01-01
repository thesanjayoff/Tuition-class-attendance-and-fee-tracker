/**
 * Evaluation & notebook reconciliation harness.
 * Verifies a synthetic 3-month anonymised tutor notebook fixture (integer paise)
 * and prints the evaluation checklist metrics for pilot runs.
 */
import assert from 'node:assert/strict';

const notebookFixture = {
  note: 'Synthetic 3-month anonymised tutor notebook fixture for reconciliation test (fictional amounts)',
  months: ['2026-10', '2026-11', '2026-12'],
  students: [
    {
      id: 'anon_01',
      entries: [
        { type: 'charge', amountPaise: 120000 },
        { type: 'payment', amountPaise: 100000 },
        { type: 'charge', amountPaise: 120000 },
        { type: 'payment', amountPaise: 140000 },
        { type: 'charge', amountPaise: 120000 },
        { type: 'payment', amountPaise: 60000 },
      ],
      expectedTutorNotebookBalancePaise: 60000, // ₹600 due
    },
    {
      id: 'anon_02',
      entries: [
        { type: 'charge', amountPaise: 180000 },
        { type: 'payment', amountPaise: 180000 },
        { type: 'charge', amountPaise: 180000 },
        { type: 'credit', amountPaise: 20000 }, // manual missed-class credit
        { type: 'payment', amountPaise: 160000 },
        { type: 'charge', amountPaise: 180000 },
        { type: 'payment', amountPaise: 200000 }, // ₹200 advance
      ],
      expectedTutorNotebookBalancePaise: -20000,
    },
    {
      id: 'anon_03',
      entries: [
        { type: 'charge', amountPaise: 20000 * 8 }, // per-class: 8 classes
        { type: 'charge', amountPaise: 20000 * 8 }, // duplicate entry
        { type: 'reversal', amountPaise: 20000 * 8 }, // visible reversal
        { type: 'payment', amountPaise: 160000 },
      ],
      expectedTutorNotebookBalancePaise: 0,
    },
  ],
};

function delta(e) {
  if (e.type === 'charge' || e.type === 'refund') return e.amountPaise;
  return -e.amountPaise;
}

for (const stu of notebookFixture.students) {
  const actual = stu.entries.reduce((sum, e) => sum + delta(e), 0);
  assert.equal(actual, stu.expectedTutorNotebookBalancePaise, `Mismatch for ${stu.id}`);
  console.log(`PASS ${stu.id}: ledger=${actual} paise === notebook=${stu.expectedTutorNotebookBalancePaise} paise`);
}

console.log('\nSynthetic 3-month reconciliation PASSED (3/3 accounts exact to 0 paise).');
console.log('NOTE: Real tutor/parent field trials (4 tutors x 2 months, 15 parents, Tamil ASR WER) are NOT fabricated and must be executed locally with consent.');
