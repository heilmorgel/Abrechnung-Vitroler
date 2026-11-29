import "./styles.css";
import {
  Allocation,
  AppSettings,
  ManualReadingInput,
  SCOPE_LABELS,
  Scope,
  Summary,
  api,
  eur,
} from "./api";

type Page = "overview" | "new" | "detail" | "settings";

const app = document.querySelector<HTMLDivElement>("#app")!;
let page: Page = "overview";
let detailId: number | null = null;
let filterScope: Scope | "" = "";
let flash = "";

function el(html: string): string {
  return html.trim();
}

async function navigate(next: Page, id?: number) {
  page = next;
  detailId = id ?? null;
  await render();
}

function moneyCells(amounts?: Record<string, number> | null): string {
  if (!amounts) return "<td>—</td><td>—</td><td>—</td>";
  return `<td>${eur(amounts.EG ?? 0)}</td><td>${eur(amounts["1OG"] ?? 0)}</td><td>${eur(amounts["2OG"] ?? 0)}</td>`;
}

async function renderOverview() {
  const [summary, invoices] = await Promise.all([
    api.summary(),
    api.listInvoices(filterScope || undefined),
  ]);
  const s = summary as Summary;

  return el(`
    <section class="panel grid stats">
      <div class="stat"><strong>${eur(s.totals.EG || 0)}</strong><span>Summe EG</span></div>
      <div class="stat"><strong>${eur(s.totals["1OG"] || 0)}</strong><span>Summe 1. OG</span></div>
      <div class="stat"><strong>${eur(s.totals["2OG"] || 0)}</strong><span>Summe 2. OG</span></div>
      <div class="stat"><strong>${s.count}</strong><span>Rechnungen</span></div>
    </section>
    <section class="panel">
      <div class="form-grid" style="margin-bottom:1rem;align-items:end">
        <label>Scope filtern
          <select id="filter-scope">
            <option value="">Alle</option>
            <option value="fernwaerme">Fernwärme</option>
            <option value="wasser_abwasser">Wasser / Abwasser</option>
            <option value="strom">Strom</option>
          </select>
        </label>
        <div class="row-actions">
          <button class="btn primary" id="btn-new">Neue Rechnung</button>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Datum</th><th>Scope</th><th>Periode</th><th>Betrag</th>
            <th>EG</th><th>1. OG</th><th>2. OG</th>
          </tr>
        </thead>
        <tbody>
          ${
            invoices.length === 0
              ? `<tr><td colspan="7" class="muted">Noch keine Rechnungen.</td></tr>`
              : invoices
                  .map(
                    (inv) => `
            <tr class="clickable" data-id="${inv.id}">
              <td>${inv.invoice_date}</td>
              <td><span class="badge">${SCOPE_LABELS[inv.scope]}</span></td>
              <td>${inv.period_start} – ${inv.period_end}</td>
              <td>${eur(inv.amount)}</td>
              ${moneyCells(inv.allocation?.amounts)}
            </tr>`
                  )
                  .join("")
          }
        </tbody>
      </table>
    </section>
  `);
}

function bindOverview() {
  const sel = document.querySelector<HTMLSelectElement>("#filter-scope");
  if (sel) {
    sel.value = filterScope;
    sel.addEventListener("change", async () => {
      filterScope = sel.value as Scope | "";
      await render();
    });
  }
  document.querySelector("#btn-new")?.addEventListener("click", () => navigate("new"));
  document.querySelectorAll<HTMLTableRowElement>("tr[data-id]").forEach((row) => {
    row.addEventListener("click", () => navigate("detail", Number(row.dataset.id)));
  });
}

async function renderNew() {
  return el(`
    <section class="panel">
      <h2 style="margin-top:0;font-family:Fraunces,serif">Rechnung erfassen</h2>
      <form id="invoice-form" class="form-grid">
        <label>Scope
          <select name="scope" required>
            <option value="fernwaerme">Fernwärme</option>
            <option value="wasser_abwasser">Wasser / Abwasser</option>
            <option value="strom">Strom</option>
          </select>
        </label>
        <label>Rechnungsdatum
          <input type="date" name="invoice_date" required />
        </label>
        <label>Zeitraum von
          <input type="date" name="period_start" required />
        </label>
        <label>Zeitraum bis
          <input type="date" name="period_end" required />
        </label>
        <label>Gesamtbetrag (€)
          <input type="number" name="amount" step="0.01" min="0.01" required />
        </label>
        <label>Rechnungsnummer
          <input type="text" name="number" />
        </label>
        <label style="grid-column:1/-1">Notiz
          <textarea name="note"></textarea>
        </label>
        <label style="grid-column:1/-1">Datei (PDF/Bild)
          <input type="file" name="file" accept=".pdf,image/*" />
        </label>
      </form>
      <div id="preview-box"></div>
      <div class="row-actions">
        <button class="btn" id="btn-preview">Vorschau berechnen</button>
        <button class="btn primary" id="btn-save">Speichern</button>
        <button class="btn" id="btn-cancel">Abbrechen</button>
      </div>
    </section>
  `);
}

type PendingAction = "preview" | "save";

interface DialogField {
  key: string;
  label: string;
  value: string;
  interpolated: boolean;
  hint: string;
  hintKind: "" | "ok" | "warn";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDeDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  if (!year || !month || !day) return iso;
  return `${day}.${month}.${year}`;
}

function readingLabel(token: string): { key: string; label: string } {
  const at = token.lastIndexOf("@");
  const key = at >= 0 ? token.slice(0, at) : token;
  const date = at >= 0 ? formatDeDate(token.slice(at + 1)) : "";
  let role = key;
  let boundary = "";
  if (key.endsWith("_start")) {
    role = key.slice(0, -"_start".length);
    boundary = "Anfang";
  } else if (key.endsWith("_end")) {
    role = key.slice(0, -"_end".length);
    boundary = "Ende";
  }
  const name = ENTITY_FIELDS.find((field) => field.key === role)?.label ?? role;
  const parts = [name, boundary, date].filter(Boolean);
  return { key, label: parts.join(" · ") };
}

function asMissing(payload: unknown): { message: string; missing: string[] } | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as { error?: string; message?: string; missing?: unknown };
  if (body.error !== "missing_readings") return null;
  const missing = Array.isArray(body.missing) ? body.missing.map(String) : [];
  return { message: body.message || "Zählerstände fehlen an den Periodengrenzen.", missing };
}

function showPreview(box: HTMLElement, allocation: Allocation) {
  box.innerHTML = `
    <div class="alert ok">
      Aufteilung (${allocation.method}${allocation.interpolated ? ", interpoliert" : ""}):
      EG ${eur(allocation.amounts.EG)}, 1. OG ${eur(allocation.amounts["1OG"])}, 2. OG ${eur(allocation.amounts["2OG"])}
    </div>`;
}

function closeReadingsDialog() {
  document.getElementById("readings-dialog")?.remove();
}

function bindNew() {
  const form = document.querySelector<HTMLFormElement>("#invoice-form")!;
  const box = document.querySelector<HTMLElement>("#preview-box")!;
  let pendingAction: PendingAction = "preview";
  let fields: DialogField[] = [];

  document.querySelector("#btn-cancel")?.addEventListener("click", () => navigate("overview"));

  function periodFromForm() {
    const fd = new FormData(form);
    return {
      fd,
      scope: String(fd.get("scope")) as Scope,
      period_start: String(fd.get("period_start") || ""),
      period_end: String(fd.get("period_end") || ""),
      amount: Number(fd.get("amount")),
    };
  }

  function showError(err: Error & { detail?: unknown }) {
    const text = escapeHtml(JSON.stringify(err.detail ?? err.message));
    const msg = document.querySelector("#readings-dialog-msg");
    const html = `<div class="alert error">${text}</div>`;
    if (msg) msg.innerHTML = html;
    else box.innerHTML = html;
  }

  function syncFieldsFromDom() {
    document.querySelectorAll<HTMLInputElement>("#readings-dialog [data-reading]").forEach((input) => {
      const field = fields.find((item) => item.key === input.dataset.reading);
      if (!field) return;
      if (field.interpolated && input.value !== field.value) {
        field.interpolated = false;
        field.hint = "";
        field.hintKind = "";
      }
      field.value = input.value;
    });
  }

  function renderReadingsDialog(message: string) {
    closeReadingsDialog();
    const host = document.createElement("div");
    host.id = "readings-dialog";
    host.className = "modal-backdrop";
    host.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="readings-title">
        <h2 id="readings-title">Fehlende Zählerstände</h2>
        <p>${escapeHtml(message)}</p>
        <div class="modal-fields">
          ${fields
            .map(
              (field) => `
            <label>${escapeHtml(field.label)}
              <input type="number" step="any" data-reading="${escapeHtml(field.key)}" value="${escapeHtml(field.value)}" />
              ${
                field.hint
                  ? `<span class="field-hint ${field.hintKind}">${escapeHtml(field.hint)}</span>`
                  : ""
              }
            </label>`
            )
            .join("")}
        </div>
        <div id="readings-dialog-msg"></div>
        <div class="row-actions">
          <button type="button" class="btn" id="btn-interpolate">Interpolierte Werte eintragen</button>
          <button type="button" class="btn primary" id="btn-apply-readings">Übernehmen</button>
          <button type="button" class="btn" id="btn-close-readings">Abbrechen</button>
        </div>
      </div>`;
    document.body.appendChild(host);

    host.querySelectorAll<HTMLInputElement>("[data-reading]").forEach((input) => {
      input.addEventListener("input", () => {
        const field = fields.find((item) => item.key === input.dataset.reading);
        if (!field) return;
        if (field.interpolated && input.value !== field.value) {
          field.interpolated = false;
          field.hint = "";
          field.hintKind = "";
          input.parentElement?.querySelector(".field-hint")?.remove();
        }
        field.value = input.value;
      });
    });
    host.querySelector("#btn-close-readings")?.addEventListener("click", closeReadingsDialog);
    host.querySelector("#btn-interpolate")?.addEventListener("click", () => fillInterpolated());
    host.querySelector("#btn-apply-readings")?.addEventListener("click", () => applyReadings());
  }

  function openReadingsDialog(action: PendingAction, message: string, missing: string[]) {
    pendingAction = action;
    const previous = new Map(fields.map((field) => [field.key, field]));
    fields = missing.map((token) => {
      const parsed = readingLabel(token);
      const kept = previous.get(parsed.key);
      return {
        key: parsed.key,
        label: parsed.label,
        value: kept?.value ?? "",
        interpolated: kept?.interpolated ?? false,
        hint: kept?.hint ?? "",
        hintKind: kept?.hintKind ?? "",
      };
    });
    renderReadingsDialog(message);
  }

  async function preview(manual?: Record<string, ManualReadingInput>) {
    const period = periodFromForm();
    try {
      const result = await api.preview({
        scope: period.scope,
        period_start: period.period_start,
        period_end: period.period_end,
        amount: period.amount,
        ...(manual ? { manual_readings: manual } : {}),
      });
      const missing = asMissing(result);
      if (missing) {
        openReadingsDialog("preview", missing.message, missing.missing);
        return;
      }
      closeReadingsDialog();
      showPreview(box, result as Allocation);
    } catch (e) {
      showError(e as Error & { detail?: unknown });
    }
  }

  async function save(manual?: Record<string, ManualReadingInput>) {
    const period = periodFromForm();
    if (manual) period.fd.set("manual_readings", JSON.stringify(manual));
    try {
      const inv = await api.createInvoice(period.fd);
      closeReadingsDialog();
      flash = "Rechnung gespeichert.";
      await navigate("detail", inv.id);
    } catch (e) {
      const err = e as Error & { status?: number; detail?: { detail?: unknown } };
      const missing = asMissing(err.detail?.detail) || asMissing(err.detail);
      if (err.status === 409 && missing) {
        openReadingsDialog("save", missing.message, missing.missing);
        return;
      }
      showError(err);
    }
  }

  async function fillInterpolated() {
    syncFieldsFromDom();
    const period = periodFromForm();
    const msg = document.querySelector("#readings-dialog-msg");
    if (!period.period_start || !period.period_end) {
      if (msg) msg.innerHTML = `<div class="alert error">Bitte zuerst den Zeitraum eintragen.</div>`;
      return;
    }
    const button = document.querySelector<HTMLButtonElement>("#btn-interpolate");
    if (button) button.disabled = true;
    try {
      const result = await api.suggestReadings({
        scope: period.scope,
        period_start: period.period_start,
        period_end: period.period_end,
        keys: fields.map((field) => field.key),
      });
      const byKey = new Map(result.suggestions.map((item) => [item.key, item]));
      for (const field of fields) {
        const suggestion = byKey.get(field.key);
        if (!suggestion || suggestion.value == null) {
          if (!field.value.trim()) {
            field.hint = "nicht interpolierbar";
            field.hintKind = "warn";
            field.interpolated = false;
          }
          continue;
        }
        field.value = String(suggestion.value);
        field.interpolated = suggestion.interpolated;
        field.hint = suggestion.interpolated ? "interpoliert" : "bekannter Stand";
        field.hintKind = "ok";
      }
      renderReadingsDialog(
        document.querySelector("#readings-dialog p")?.textContent ||
          "Zählerstände fehlen an den Periodengrenzen."
      );
    } catch (e) {
      if (button) button.disabled = false;
      showError(e as Error & { detail?: unknown });
    }
  }

  function applyReadings() {
    syncFieldsFromDom();
    const manual: Record<string, ManualReadingInput> = {};
    for (const field of fields) {
      if (field.value.trim() === "" || Number.isNaN(Number(field.value))) {
        const msg = document.querySelector("#readings-dialog-msg");
        if (msg) {
          msg.innerHTML = `<div class="alert error">Bitte alle fehlenden Stände eintragen.</div>`;
        }
        return;
      }
      manual[field.key] = { value: Number(field.value), interpolated: field.interpolated };
    }
    if (pendingAction === "save") void save(manual);
    else void preview(manual);
  }

  document.querySelector("#btn-preview")?.addEventListener("click", () => preview());
  document.querySelector("#btn-save")?.addEventListener("click", () => save());
}

async function renderDetail() {
  const inv = await api.getInvoice(detailId!);
  const a = inv.allocation;
  const details = a?.details || {};
  return el(`
    <section class="panel">
      <h2 style="margin-top:0;font-family:Fraunces,serif">${SCOPE_LABELS[inv.scope]} · ${eur(inv.amount)}</h2>
      <p class="muted">${inv.invoice_date} · Periode ${inv.period_start} – ${inv.period_end}
        ${inv.number ? ` · Nr. ${inv.number}` : ""}</p>
      ${inv.note ? `<p>${inv.note}</p>` : ""}
      <div class="detail-amounts" style="margin:1rem 0">
        <div class="stat panel" style="margin:0"><strong>${eur(a?.amounts.EG ?? 0)}</strong><span>EG</span></div>
        <div class="stat panel" style="margin:0"><strong>${eur(a?.amounts["1OG"] ?? 0)}</strong><span>1. OG</span></div>
        <div class="stat panel" style="margin:0"><strong>${eur(a?.amounts["2OG"] ?? 0)}</strong><span>2. OG</span></div>
      </div>
      ${
        a?.method === "verbrauch" && inv.scope === "fernwaerme"
          ? `<div class="muted">Heizung: ${eur(Number(details.kosten_hz || 0))} · Warmwasser-Erzeugung: ${eur(Number(details.kosten_ww || 0))}</div>`
          : ""
      }
      ${a?.interpolated ? `<div class="alert warn">Mindestens ein Zählerstand wurde interpoliert.</div>` : ""}
      ${inv.file_path ? `<p><a href="api/invoices/${inv.id}/file" target="_blank">Datei öffnen</a></p>` : ""}
      <details style="margin-top:1rem">
        <summary>Rohdaten Allocation</summary>
        <pre style="overflow:auto">${JSON.stringify(a, null, 2)}</pre>
      </details>
      <div class="row-actions">
        <button class="btn" id="btn-back">Zurück</button>
        <button class="btn" id="btn-delete" style="color:var(--danger)">Löschen</button>
      </div>
    </section>
  `);
}

function bindDetail(invId: number) {
  document.querySelector("#btn-back")?.addEventListener("click", () => navigate("overview"));
  document.querySelector("#btn-delete")?.addEventListener("click", async () => {
    if (!confirm("Rechnung wirklich löschen?")) return;
    await api.deleteInvoice(invId);
    flash = "Rechnung gelöscht.";
    await navigate("overview");
  });
}

const ENTITY_FIELDS: { key: keyof AppSettings["entities"]; label: string }[] = [
  { key: "wmz_eg", label: "WMZ EG" },
  { key: "wmz_1og", label: "WMZ 1. OG" },
  { key: "wmz_2og", label: "WMZ 2. OG" },
  { key: "wmz_gesamt", label: "WMZ Gesamt" },
  { key: "ww_eg", label: "WW EG" },
  { key: "ww_1og", label: "WW 1. OG" },
  { key: "ww_2og", label: "WW 2. OG" },
  { key: "ww_gesamt", label: "WW Gesamt" },
  { key: "wasser_eg", label: "Wasser EG" },
  { key: "wasser_1og", label: "Wasser 1. OG" },
  { key: "wasser_2og", label: "Wasser 2. OG" },
  { key: "strom_eg", label: "Strom EG" },
  { key: "strom_1og", label: "Strom 1. OG" },
  { key: "strom_2og", label: "Strom 2. OG" },
  { key: "strom_gesamt", label: "Strom Gesamt (optional)" },
];

async function renderSettings() {
  const s = await api.getSettings();
  const scopes: Scope[] = ["fernwaerme", "wasser_abwasser", "strom"];
  return el(`
    <section class="panel scope-settings">
      <h2 style="margin:0;font-family:Fraunces,serif">Einstellungen</h2>
      ${scopes
        .map((scope) => {
          const cfg = s.scopes[scope] || { method: "fix_prozent", percent: { EG: 50, "1OG": 25, "2OG": 25 } };
          return `
          <div class="scope-block panel" style="margin:0" data-scope="${scope}">
            <h3>${SCOPE_LABELS[scope]}</h3>
            <div class="form-grid">
              <label>Methode
                <select class="method">
                  <option value="verbrauch" ${cfg.method === "verbrauch" ? "selected" : ""}>Verbrauchsbasiert</option>
                  <option value="fix_prozent" ${cfg.method === "fix_prozent" ? "selected" : ""}>Fixe Prozente</option>
                </select>
              </label>
              <label>EG %
                <input type="number" class="pct-eg" step="0.01" value="${cfg.percent.EG}" />
              </label>
              <label>1. OG %
                <input type="number" class="pct-1og" step="0.01" value="${cfg.percent["1OG"]}" />
              </label>
              <label>2. OG %
                <input type="number" class="pct-2og" step="0.01" value="${cfg.percent["2OG"]}" />
              </label>
            </div>
          </div>`;
        })
        .join("")}
      <div class="panel" style="margin:0">
        <h3 style="margin-top:0;font-family:Fraunces,serif">Fernwärme-Optionen</h3>
        <label>
          <span><input type="checkbox" id="ww-residual" ${s.ww_1og_residual ? "checked" : ""} />
          WW 1. OG als Rest (Gesamt − EG − 2. OG), wie in der Excel</span>
        </label>
      </div>
      <div class="panel" style="margin:0">
        <h3 style="margin-top:0;font-family:Fraunces,serif">Entity-Mapping (Home Assistant)</h3>
        <p class="muted">Sensor- oder Helfer-Entity-IDs, z. B. <code>sensor.wmz_eg</code> oder <code>input_number.ww_eg</code>.</p>
        <div class="entity-grid">
          ${ENTITY_FIELDS.map(
            (f) => `
            <label>${f.label}
              <input type="text" data-entity="${f.key}" value="${s.entities[f.key] || ""}" placeholder="sensor...." />
            </label>`
          ).join("")}
        </div>
      </div>
      <div id="settings-msg"></div>
      <div class="row-actions">
        <button class="btn primary" id="btn-save-settings">Speichern</button>
      </div>
    </section>
  `);
}

function bindSettings() {
  document.querySelector("#btn-save-settings")?.addEventListener("click", async () => {
    const scopes: Record<string, any> = {};
    document.querySelectorAll<HTMLElement>(".scope-block").forEach((block) => {
      const scope = block.dataset.scope!;
      scopes[scope] = {
        method: block.querySelector<HTMLSelectElement>(".method")!.value,
        percent: {
          EG: Number(block.querySelector<HTMLInputElement>(".pct-eg")!.value),
          "1OG": Number(block.querySelector<HTMLInputElement>(".pct-1og")!.value),
          "2OG": Number(block.querySelector<HTMLInputElement>(".pct-2og")!.value),
        },
      };
    });
    const entities: Record<string, string> = {};
    document.querySelectorAll<HTMLInputElement>("[data-entity]").forEach((input) => {
      entities[input.dataset.entity!] = input.value.trim();
    });
    const body: AppSettings = {
      scopes,
      entities: entities as unknown as AppSettings["entities"],
      ww_1og_residual: document.querySelector<HTMLInputElement>("#ww-residual")!.checked,
    };
    const msg = document.querySelector("#settings-msg")!;
    try {
      await api.saveSettings(body);
      msg.innerHTML = `<div class="alert ok">Einstellungen gespeichert.</div>`;
    } catch (e) {
      const err = e as Error & { detail?: unknown };
      msg.innerHTML = `<div class="alert error">${JSON.stringify(err.detail ?? err.message)}</div>`;
    }
  });
}

async function render() {
  closeReadingsDialog();
  const flashHtml = flash ? `<div class="alert ok">${flash}</div>` : "";
  flash = "";
  app.innerHTML = `
    <header class="app-header">
      <div>
        <h1>Abrechnung Vitroler</h1>
        <p>Kondominiums-Spesen · EG · 1. OG · 2. OG</p>
      </div>
      <nav>
        <button data-nav="overview" class="${page === "overview" || page === "detail" ? "active" : ""}">Übersicht</button>
        <button data-nav="new" class="${page === "new" ? "active" : ""}">Neue Rechnung</button>
        <button data-nav="settings" class="${page === "settings" ? "active" : ""}">Einstellungen</button>
      </nav>
    </header>
    ${flashHtml}
    <div id="content"><div class="panel muted">Laden…</div></div>
  `;
  app.querySelectorAll<HTMLButtonElement>("nav button").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.nav as Page));
  });

  const content = app.querySelector("#content")!;
  try {
    if (page === "overview") {
      content.innerHTML = await renderOverview();
      bindOverview();
    } else if (page === "new") {
      content.innerHTML = await renderNew();
      bindNew();
    } else if (page === "detail" && detailId != null) {
      content.innerHTML = await renderDetail();
      bindDetail(detailId);
    } else if (page === "settings") {
      content.innerHTML = await renderSettings();
      bindSettings();
    }
  } catch (e) {
    const err = e as Error;
    content.innerHTML = `<div class="alert error">Fehler: ${err.message}</div>`;
  }
}

render();
