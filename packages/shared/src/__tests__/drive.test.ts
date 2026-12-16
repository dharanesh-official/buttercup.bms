import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeDriveFileName,
  sanitizeDriveFolderName,
  getInvoiceYearFromDate,
  getInvoiceYearFolderName,
  buildUniqueDriveFileName,
  validateUploadFileSpec
} from '../index';

test('Drive File & Folder Sanitization Prevents Path Traversal', () => {
  assert.equal(sanitizeDriveFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeDriveFileName('..\\..\\evil<script>.jpg'), 'evil_script.jpg');
  assert.equal(sanitizeDriveFolderName('Grand / Hall : *? 2026'), 'Grand Hall 2026');

  const unique1 = buildUniqueDriveFileName('stage photo.png', 'req_123456');
  assert.equal(unique1, 'stage_photo_req123456.png');
});

test('Yearly Invoice Folder Naming Resolves Current and Rollover Years', () => {
  assert.equal(getInvoiceYearFromDate('2026-12-31'), 2026);
  assert.equal(getInvoiceYearFolderName(2026), '2026_Invoice');
  assert.equal(getInvoiceYearFromDate('2027-01-01'), 2027);
  assert.equal(getInvoiceYearFolderName(2027), '2027_Invoice');
});

test('Magic Byte File Validation Accepts Real Media/PDF and Blocks Spoofed Executables', () => {
  const realJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const jpgCheck = validateUploadFileSpec({
    kind: 'VENUE_PHOTO',
    fileName: 'venue.jpg',
    claimedMime: 'image/jpeg',
    sizeBytes: 1024,
    headerBytes: realJpeg
  });
  assert.equal(jpgCheck.ok, true);

  const realPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const pdfVenue = validateUploadFileSpec({
    kind: 'VENUE_PHOTO',
    fileName: 'venue.pdf',
    claimedMime: 'application/pdf',
    sizeBytes: 1024,
    headerBytes: realPdf
  });
  assert.equal(pdfVenue.ok, false);

  const pdfInvoice = validateUploadFileSpec({
    kind: 'INVOICE',
    fileName: 'vendor_bill.pdf',
    claimedMime: 'application/pdf',
    sizeBytes: 1024,
    headerBytes: realPdf
  });
  assert.equal(pdfInvoice.ok, true);

  // Disguised Windows EXE renamed to .jpg
  const fakeExeAsJpg = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
  const blockedSpoof = validateUploadFileSpec({
    kind: 'INVOICE',
    fileName: 'malware.jpg',
    claimedMime: 'image/jpeg',
    sizeBytes: 2048,
    headerBytes: fakeExeAsJpg
  });
  assert.equal(blockedSpoof.ok, false);

  // SVG blocked for XSS defense
  const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
  const blockedSvg = validateUploadFileSpec({
    kind: 'VENUE_PHOTO',
    fileName: 'vector.svg',
    claimedMime: 'image/svg+xml',
    sizeBytes: svgBytes.length,
    headerBytes: svgBytes
  });
  assert.equal(blockedSvg.ok, false);

  // Exact 2.5 MB allowed for both venue photo and invoice
  const exactLimitJpg = validateUploadFileSpec({
    kind: 'VENUE_PHOTO',
    fileName: 'exact.jpg',
    claimedMime: 'image/jpeg',
    sizeBytes: 2.5 * 1024 * 1024,
    headerBytes: realJpeg
  });
  assert.equal(exactLimitJpg.ok, true);

  const exactLimitPdf = validateUploadFileSpec({
    kind: 'INVOICE',
    fileName: 'exact.pdf',
    claimedMime: 'application/pdf',
    sizeBytes: 2.5 * 1024 * 1024,
    headerBytes: realPdf
  });
  assert.equal(exactLimitPdf.ok, true);

  // Oversize blocked (>2.5 MB for Venue and Invoice)
  const tooLargeVenue = validateUploadFileSpec({
    kind: 'VENUE_PHOTO',
    fileName: 'huge.jpg',
    claimedMime: 'image/jpeg',
    sizeBytes: 2.5 * 1024 * 1024 + 1,
    headerBytes: realJpeg
  });
  assert.equal(tooLargeVenue.ok, false);
  assert.match(tooLargeVenue.error, /2\.5 MB/);

  const tooLargeInvoice = validateUploadFileSpec({
    kind: 'INVOICE',
    fileName: 'huge.pdf',
    claimedMime: 'application/pdf',
    sizeBytes: 2.5 * 1024 * 1024 + 1,
    headerBytes: realPdf
  });
  assert.equal(tooLargeInvoice.ok, false);
  assert.match(tooLargeInvoice.error, /2\.5 MB/);

  // OOXML DOCX / XLSX uploaded with empty or generic octet-stream MIME from mobile/Windows
  const pkZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  const docxCheck = validateUploadFileSpec({
    kind: 'INVOICE',
    fileName: 'contract.docx',
    claimedMime: 'application/octet-stream',
    sizeBytes: 4096,
    headerBytes: pkZip
  });
  assert.equal(docxCheck.ok, true);
  if (docxCheck.ok) {
    assert.equal(
      docxCheck.detectedMime,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  }

  const xlsxCheck = validateUploadFileSpec({
    kind: 'INVOICE',
    fileName: 'ledger.xlsx',
    claimedMime: '',
    sizeBytes: 4096,
    headerBytes: pkZip
  });
  assert.equal(xlsxCheck.ok, true);
  if (xlsxCheck.ok) {
    assert.equal(
      xlsxCheck.detectedMime,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }
});
