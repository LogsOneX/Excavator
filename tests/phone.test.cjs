const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const sandbox = {};
vm.runInNewContext(readFileSync("extension/lib/phone.js", "utf8"), sandbox);
const { normalizePhone, csvCell, toCSV } = sandbox.WAGroupTools;

test("normalisasi nomor internasional, lokal, dan karakter arah", () => {
  assert.equal(
    normalizePhone("\u200e+62 812-3456-7890\u200f"),
    "+6281234567890",
  );
  assert.equal(normalizePhone("0812 3456 7890"), "+6281234567890");
  assert.equal(normalizePhone("00 44 7700 900123"), "+447700900123");
  assert.equal(normalizePhone("07700 900123", "44"), "+447700900123");
  assert.equal(normalizePhone("+1 (202) 555-0123"), "+12025550123");
});

test("menolak kalimat, nama, tanggal, dan nomor tidak valid", () => {
  for (const raw of [
    "Andi",
    "Hubungi +6281234567890",
    "6281234567890",
    "12345678",
    "28-11-2026",
    "+000123456789",
    "+1234",
    "+1234567890123456",
    "+62812<script>",
    "+62 812 / 3456",
  ]) {
    assert.equal(normalizePhone(raw), null, raw);
  }
  assert.equal(normalizePhone("081234567890", "abc"), null);
});

test("CSV escape dan formula injection termasuk whitespace", () => {
  assert.equal(csvCell('Andi, "A"'), '"Andi, ""A"""');
  for (const value of [
    "=cmd()",
    "+6281234567890",
    "-1+1",
    "@SUM(1)",
    "\t=cmd()",
    "  =1+1",
    "\n=cmd()",
  ]) {
    assert.equal(csvCell(value), "\"'" + value + '"');
  }
  const csv = toCSV([{ name: "=1+1", phone: "+6281234567890" }], "Grup, A");
  assert.ok(
    csv.startsWith(
      '\uFEFF"nama_grup","nama_kontak","nomor_wa","peran","admin","member","status_nomor"\r\n',
    ),
  );
  assert.ok(
    csv.includes(
      '"Grup, A","\'=1+1","\'+6281234567890","Member","Tidak","Ya","Dari daftar"\r\n',
    ),
  );
});

test("CSV dan TXT menyertakan Admin/Member serta anggota tanpa nomor", () => {
  const rows = [
    {
      name: "Budi",
      phone: "+6281234567890",
      role: "Admin",
      numberStatus: "Info kontak",
    },
    {
      name: "Sari",
      phone: "",
      role: "Member",
      numberStatus: "Tidak ditampilkan",
    },
  ];
  const csv = toCSV(rows, "Komunitas A");
  assert.ok(
    csv.includes(
      '"Komunitas A","Budi","\'+6281234567890","Admin","Ya","Tidak","Info kontak"',
    ),
  );
  assert.ok(
    csv.includes(
      '"Komunitas A","Sari","","Member","Tidak","Ya","Tidak ditampilkan"',
    ),
  );
  const txt = sandbox.WAGroupTools.toTXT(rows, "Komunitas A");
  assert.ok(
    txt.includes(
      "Komunitas A\tBudi\t'+6281234567890\tAdmin\tYa\tTidak\tInfo kontak",
    ),
  );
  assert.equal(txt.trim().split("\r\n").length, 3);
});
