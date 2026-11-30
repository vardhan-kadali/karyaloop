import type { PrintRegisterModel } from '../export/printRegister';

interface PrintableRegisterProps {
  model: PrintRegisterModel;
}

export function PrintableRegister({ model }: PrintableRegisterProps) {
  return (
    <section
      className="print-only-register"
      aria-label="Printable Anganwadi Growth Register"
    >
      <header className="print-register-header">
        <h1>{model.title}</h1>
        <div className="print-disclaimer-box">
          <strong>{model.disclaimerTitle}</strong>
          <p>
            {model.disclaimerText} Synthetic prototype data only — do not use this printout as a
            clinical or medical assessment.
          </p>
        </div>
        <div className="print-register-meta">
          <span>
            <strong>Printed (UTC):</strong> {model.printedAtDisplay}
          </span>
          <span>
            <strong>Records Shown:</strong> {model.shownCount} of {model.totalLocalCount} local
          </span>
          <span>
            <strong>Scope:</strong> {model.filterSummary}
          </span>
        </div>
      </header>

      {model.isEmpty ? (
        <div className="print-empty-box">
          <p>
            No locally stored synthetic growth records match this register view. Zero records were
            omitted or modified.
          </p>
        </div>
      ) : (
        <table className="print-register-table">
          <thead>
            <tr>
              <th scope="col" className="col-id">
                Record ID
              </th>
              <th scope="col" className="col-name">
                Child Name
              </th>
              <th scope="col" className="col-age">
                Age
              </th>
              <th scope="col" className="col-num">
                Weight
              </th>
              <th scope="col" className="col-num">
                Height
              </th>
              <th scope="col" className="col-date">
                Entry Date (UTC)
              </th>
              <th scope="col" className="col-lang">
                Language
              </th>
              <th scope="col" className="col-sync">
                Sync Status
              </th>
              <th scope="col" className="col-screen">
                DEMO Screening
              </th>
            </tr>
          </thead>
          <tbody>
            {model.rows.map((row) => (
              <tr key={row.id} className={row.isAlert ? 'print-row-alert' : undefined}>
                <td className="mono-text">{row.id}</td>
                <td>{row.childName}</td>
                <td>{row.ageDisplay}</td>
                <td>{row.weightDisplay}</td>
                <td>{row.heightDisplay}</td>
                <td className="mono-text">{row.entryDateDisplay}</td>
                <td>{row.languageDisplay}</td>
                <td>{row.syncStatusDisplay}</td>
                <td>
                  <strong>{row.screeningBadge}:</strong> {row.screeningDisplay}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
