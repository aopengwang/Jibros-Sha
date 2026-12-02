import { useEffect, useState } from "react";
import { CURRENT_VERSION, DEVLOG, type DevLogEntry } from "../devlog";
import { getLang, t, useLang } from "../i18n";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import s from "./DevLog.module.css";

const SEEN_KEY = "sgs.devlogSeen"; // the last version whose "What's new" this browser has seen

function seen(): string | null {
  // A browser driven by automation (the Playwright tests) never gets the pop-up in its way.
  if (typeof navigator !== "undefined" && navigator.webdriver) return CURRENT_VERSION;
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return CURRENT_VERSION; // (storage blocked: never nag)
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, CURRENT_VERSION);
  } catch {
    /* (storage blocked) */
  }
}

function Entry({ e, latest }: { e: DevLogEntry; latest?: boolean }) {
  const items = getLang() === "zh" ? e.zh : e.en;
  return (
    <section className={`${s.entry} ${latest ? s.latest : ""} devlog-entry`}>
      <h3 className={s.version}>
        {t("devlog.version", { v: e.version })}
        <span className={s.date}>{e.date}</span>
      </h3>
      <ul className={s.items}>
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </section>
  );
}

/** The whole dev log (every version, newest first), or just the latest ("What's new"). */
function DevLogDialog({ open, whatsNew, onClose }: { open: boolean; whatsNew: boolean; onClose: () => void }) {
  useLang();
  const [all, setAll] = useState(!whatsNew);
  useEffect(() => setAll(!whatsNew), [whatsNew, open]);
  const shown = all ? DEVLOG : DEVLOG.slice(0, 1);
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      className="devlog"
      title={whatsNew && !all ? t("devlog.whatsNew", { v: CURRENT_VERSION }) : t("devlog.title")}
    >
      <div className={s.list}>
        {shown.map((e, i) => (
          <Entry key={e.version} e={e} latest={i === 0} />
        ))}
      </div>
      <div className={s.actions}>
        {!all && DEVLOG.length > 1 && (
          <Button variant="ghost" onClick={() => setAll(true)}>
            {t("devlog.showAll")}
          </Button>
        )}
        <Button variant="primary" className="devlog-close" onClick={onClose}>
          {t("devlog.close")}
        </Button>
      </div>
    </Modal>
  );
}

/** Button (home, lobby, top bar) that opens the dev log. */
export function DevLogButton() {
  useLang();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button shape="pill" className="devlog-open" onClick={() => setOpen(true)} title={t("devlog.title")}>
        {t("devlog.open")}
      </Button>
      <DevLogDialog open={open} whatsNew={false} onClose={() => setOpen(false)} />
    </>
  );
}

/** "What's new": opens by itself the first time this browser sees a new version. */
export function WhatsNew() {
  const [open, setOpen] = useState(() => seen() !== CURRENT_VERSION);
  const close = () => {
    markSeen();
    setOpen(false);
  };
  return <DevLogDialog open={open} whatsNew onClose={close} />;
}
