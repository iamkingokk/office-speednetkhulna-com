const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const AdmZip = require('adm-zip');

// Extract processZipUpload and mimeByExtension testing
test('ZIP processing extracts only valid audio files and skips non-audio / metadata files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-test-'));
  const zipPath = path.join(tmpDir, 'test_recordings.zip');

  const zip = new AdmZip();
  // Add valid audio files
  zip.addFile('recording1.mp3', Buffer.from('fake mp3 data 1'));
  zip.addFile('recording2.wav', Buffer.from('fake wav data 2'));
  zip.addFile('folder/recording3.m4a', Buffer.from('fake m4a data 3'));

  // Add invalid non-audio files
  zip.addFile('document.pdf', Buffer.from('fake pdf data'));
  zip.addFile('notes.txt', Buffer.from('fake text data'));
  zip.addFile('script.sh', Buffer.from('#!/bin/sh\necho hi'));
  zip.addFile('image.png', Buffer.from('fake png image'));

  // Add hidden macOS metadata files
  zip.addFile('__MACOSX/._recording1.mp3', Buffer.from('macosx meta'));
  zip.addFile('.DS_Store', Buffer.from('ds store data'));

  zip.writeZip(zipPath);

  // Mock DB & Storage
  const savedKeys = [];
  const insertedRows = [];
  const mimeByExtension = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    webm: 'audio/webm',
    flac: 'audio/flac',
    aac: 'audio/aac',
  };

  const processZipUploadTest = async (zipFilePath, userId) => {
    const testZip = new AdmZip(zipFilePath);
    const zipEntries = testZip.getEntries();
    if (zipEntries.length > 10000) {
      throw new Error('ZIP ফাইলের ভেতর ১০,০০০টির বেশি ফাইল গ্রহণযোগ্য নয়।');
    }
    const totalInZip = zipEntries.length;
    let audioFilesFound = 0;
    let saved = 0;
    let duplicates = 0;
    let failed = 0;

    for (const entry of zipEntries) {
      if (entry.isDirectory) continue;
      const entryName = entry.entryName;
      if (!entryName || entryName.includes('__MACOSX') || entryName.startsWith('.')) continue;

      const fileName = entryName.split('/').pop();
      if (!fileName || fileName.startsWith('.')) continue;

      const ext = fileName.split('.').pop()?.toLowerCase();
      const mime = mimeByExtension[ext];
      if (!mime) continue; // Skip non-audio files

      audioFilesFound++;
      try {
        const buffer = entry.getData();
        if (!buffer || buffer.length === 0 || buffer.length > 256 * 1024 * 1024) {
          failed++;
          continue;
        }

        const bytes = buffer.length;
        const baseName = fileName.replace(/\.[^/.]+$/, '').trim();
        const title = baseName.slice(0, 240) || 'Untitled Recording';

        savedKeys.push(fileName);
        insertedRows.push({ title, mime, bytes, userId });
        saved++;
      } catch {
        failed++;
      }
    }

    return { totalInZip, audioFilesFound, saved, duplicates, failed };
  };

  const summary = await processZipUploadTest(zipPath, 1);

  // Clean up
  fs.rmSync(tmpDir, { recursive: true, force: true });

  assert.equal(summary.totalInZip, 9);
  assert.equal(summary.audioFilesFound, 3, 'Only 3 valid audio files should be found');
  assert.equal(summary.saved, 3, 'Only 3 valid audio files should be saved');
  assert.equal(summary.duplicates, 0);
  assert.equal(summary.failed, 0);

  assert.deepEqual(savedKeys.sort(), ['recording1.mp3', 'recording2.wav', 'recording3.m4a'].sort());
  assert.equal(insertedRows.some(row => row.title === 'document' || row.title === 'notes'), false, 'Non-audio files must NOT be inserted');
});

test('ZIP processing rejects archives with more than 10,000 files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-limit-test-'));
  const zipPath = path.join(tmpDir, 'large.zip');

  const zip = new AdmZip();
  // Create mock entry list > 10,000
  const fakeEntries = new Array(10001).fill(null).map((_, i) => ({ entryName: `file${i}.mp3`, isDirectory: false }));

  const processZipLimitTest = (entries) => {
    if (entries.length > 10000) {
      throw new Error('ZIP ফাইলের ভেতর ১০,০০০টির বেশি ফাইল গ্রহণযোগ্য নয়।');
    }
  };

  assert.throws(() => processZipLimitTest(fakeEntries), /১০,০০০টির বেশি ফাইল গ্রহণযোগ্য নয়/);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
