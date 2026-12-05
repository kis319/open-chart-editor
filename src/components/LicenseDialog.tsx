import { useEffect, useState } from "react";
import appLicense from "../../LICENSE?raw";

/** このアプリのライセンスと、含んでいるライブラリのライセンス一覧（public/THIRD_PARTY_LICENSES.txt）。 */
export function LicenseDialog(props: { onClose: () => void }) {
  const [thirdParty, setThirdParty] = useState("読み込み中…");

  useEffect(() => {
    let alive = true;
    fetch("./THIRD_PARTY_LICENSES.txt")
      .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.text(); })
      .then((text) => { if (alive) setThirdParty(text); })
      .catch(() => { if (alive) setThirdParty("ライセンス一覧を読み込めませんでした。"); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") props.onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props]);

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <section className="settings-dialog license-dialog" role="dialog" aria-modal="true" aria-label="ライセンス">
        <header>
          <h2>Open Chart Editor {__APP_VERSION__}</h2>
          <button className="btn ghost" onClick={props.onClose}>閉じる <kbd>Esc</kbd></button>
        </header>
        <div className="settings-body">
          <section className="settings-section">
            <h3>このアプリのライセンス</h3>
            <pre className="license-text">{appLicense.trim()}</pre>
          </section>
          <section className="settings-section">
            <h3>含んでいるライブラリと素材</h3>
            <pre className="license-text">{thirdParty}</pre>
          </section>
        </div>
      </section>
    </div>
  );
}
