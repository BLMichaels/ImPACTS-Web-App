/**
 * Lightweight self-check for PHI scanner heuristics (no Jest required).
 * Run: node --experimental-strip-types scripts/check-phi-scanner.mjs
 * or via ts-node if available. This file imports the compiled logic via dynamic eval of patterns.
 *
 * Prefer: cd client && npx --yes tsx ../scripts/check-phi-scanner.ts
 */
import {
  scanTextForPhi,
  scanUnknownPayload,
  enforcePhiScan,
  PhiBlockedError,
  PhiNeedsAcknowledgmentError,
  acknowledgePhiContent,
  hashPhiContent,
} from '../client/src/utils/phiScanner';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

// High: SSN
{
  const r = scanTextForPhi('SSN 123-45-6789');
  assert(r.maxSeverity === 'high', 'SSN should be high');
  assert(r.findings.some((f) => f.identifierNumber === 7), 'SSN category 7');
}

// High: MRN
{
  const r = scanTextForPhi('Patient MRN: A123456');
  assert(r.maxSeverity === 'high', 'MRN should be high');
}

// High: patient name (explicit label)
{
  const r = scanTextForPhi('The patient John Smith arrived for simulation.');
  assert(r.maxSeverity === 'high', 'patient + name should be high');
}

// Names without the word "patient"
{
  const r = scanTextForPhi('John Smith arrived for simulation debrief.');
  assert(r.findings.some((f) => f.identifierNumber === 1), 'bare First Last should flag without patient');
  assert(r.maxSeverity === 'medium' || r.maxSeverity === 'high', 'bare name at least medium');
}
{
  const r = scanTextForPhi('Emily Chen had bronchiolitis during the case review.');
  assert(r.maxSeverity === 'high', 'name + clinical cue should be high without patient');
}
{
  const r = scanTextForPhi('4 y/o Ava Martinez presented with wheezing.');
  assert(r.maxSeverity === 'high', 'age + name should be high without patient');
}
{
  const r = scanTextForPhi('Child Noah Patel was transferred after the drill.');
  assert(r.maxSeverity === 'high', 'child + name should be high');
}

// Staff names allowed
{
  const r = scanTextForPhi('Assign gap to Jane Doe and talk to John Smith about updating the policy.');
  assert(r.maxSeverity === 'none', 'staff assignment names should pass');
}
{
  const r = scanTextForPhi('Patient Safety Officer training completed with Mary Johnson.');
  assert(!r.findings.some((f) => f.identifierNumber === 1), 'Patient Safety + staff name should not flag name PHI');
}
{
  const r = scanTextForPhi('Need to meet with John Smith about the PEWS policy update.');
  assert(r.maxSeverity === 'none', 'meet with staff name should pass');
}

// Medium: phone in notes
{
  const r = scanTextForPhi('Call them at (203) 555-1212 about the drill.');
  assert(r.maxSeverity === 'medium', 'phone should be medium');
}

// Clean educational text
{
  const r = scanTextForPhi('Completed PEWS education for ED nursing staff. No patient identifiers used.');
  assert(r.maxSeverity === 'none', 'clean text should pass');
}

// Enforce + ack flow
{
  const text = 'Email nurse@example.com for scheduling';
  const r = scanTextForPhi(text);
  let threw = false;
  try {
    enforcePhiScan(r, { surface: 'test', contentForHash: text });
  } catch (e) {
    threw = e instanceof PhiNeedsAcknowledgmentError;
    if (e instanceof PhiNeedsAcknowledgmentError) {
      acknowledgePhiContent(e.contentHash);
    }
  }
  assert(threw, 'medium should need ack');
  enforcePhiScan(r, { surface: 'test', contentForHash: text }); // should not throw after ack
}

{
  const text = 'SSN 111-22-3333';
  let blocked = false;
  try {
    enforcePhiScan(scanTextForPhi(text), { surface: 'test', contentForHash: text });
  } catch (e) {
    blocked = e instanceof PhiBlockedError;
  }
  assert(blocked, 'SSN should hard-block');
}

// Dashboard department contacts: staff contactName skipped; patient name in notes blocked
{
  const r = scanUnknownPayload([
    {
      department: 'Chief Nursing Officer',
      contactName: 'Jane Doe',
      notes: 'Talk to John Smith about PEWS policy',
    },
  ]);
  assert(r.maxSeverity === 'none', 'staff contact names and talk-to phrasing should pass');
}
{
  const r = scanUnknownPayload([{ notes: 'The patient John Smith needs follow-up' }]);
  assert(r.maxSeverity === 'high', 'patient name in notes should be high');
}

// Base64 / data-URL blobs should not be scanned as narrative
{
  const r = scanUnknownPayload({
    fileName: 'policy.pdf',
    fileData: 'data:application/pdf;base64,' + 'A'.repeat(300),
    notes: 'Equipment photo of cart only',
  });
  assert(r.maxSeverity === 'none', 'fileData blobs should be skipped');
}

console.log('phiScanner self-check: OK', hashPhiContent('ok'));
