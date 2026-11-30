(() => {
  "use strict";
  const tools = (globalThis.WAGroupTools ||= {});
  const clean = (value) =>
    String(value ?? "")
      .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
      .trim();

  function normalizePhone(raw, defaultCountryCode = "62") {
    let value = clean(raw);
    if (!/^(?:\+|00|0)[\d\s().-]+$/.test(value)) return null;
    value = value.replace(/[\s().-]/g, "");
    if (value.startsWith("00")) value = "+" + value.slice(2);
    else if (value.startsWith("0")) {
      const code = String(defaultCountryCode).replace(/^\+/, "");
      if (!/^[1-9]\d{0,3}$/.test(code)) return null;
      value = "+" + code + value.slice(1);
    }
    if (!/^\+[1-9]\d{7,14}$/.test(value)) return null;
    return value;
  }

  function csvCell(raw) {
    let value = String(raw ?? "");
    if (/^[\s\uFEFF]*[=+\-@\t\r\n]/.test(value)) value = "'" + value;
    return '"' + value.replace(/"/g, '""') + '"';
  }

  function toCSV(rows, groupName = "") {
    return (
      "\uFEFF" +
      [
        exportHeaders.map(csvCell).join(","),
        ...rows.map((row) =>
          exportValues(row, groupName).map(csvCell).join(","),
        ),
      ].join("\r\n") +
      "\r\n"
    );
  }

  const exportHeaders = [
    "nama_grup",
    "nama_kontak",
    "nomor_wa",
    "peran",
    "admin",
    "member",
    "status_nomor",
  ];
  function exportValues(row, groupName) {
    const admin = row.role === "Admin";
    return [
      groupName,
      row.name || "",
      row.phone || "",
      admin ? "Admin" : "Member",
      admin ? "Ya" : "Tidak",
      admin ? "Tidak" : "Ya",
      row.numberStatus || (row.phone ? "Dari daftar" : "Belum terbaca"),
    ];
  }
  function toTXT(rows, groupName = "") {
    const cell = (value) => {
      let text = String(value ?? "").replace(/[\t\r\n]/g, " ");
      return /^[\s\uFEFF]*[=+\-@]/.test(text) ? "'" + text : text;
    };
    return (
      "\uFEFF" +
      [exportHeaders, ...rows.map((row) => exportValues(row, groupName))]
        .map((values) => values.map(cell).join("\t"))
        .join("\r\n") +
      "\r\n"
    );
  }

  Object.assign(tools, {
    normalizePhone,
    csvCell,
    toCSV,
    toTXT,
    cleanText: clean,
  });
})();
