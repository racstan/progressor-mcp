// The notice at the top of every page when the settings file can't be read (settings.ts): the
// defaults are in use, a copy of the file is kept, and nothing is saved over it until it is fixed or
// all settings are reset. Your AI sees the same warning in its status and can fix it by itself.
import { useEffect, useState } from "react";
import { getJson, live } from "./data.js";
import { sampleOn } from "./sample.js";

interface Problem {
  backup: string;
  message: string;
}

export function SettingsNotice() {
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (sampleOn()) return;
      getJson<{ problem: Problem | null }>("/api/settings/problem")
        .then((v) => alive && setProblem(v?.problem ?? null))
        .catch(() => undefined);
    };
    load();
    const stop = live.on({ settings: () => load() });
    return () => {
      alive = false;
      stop();
    };
  }, []);
  if (!problem || sampleOn()) return null;
  return (
    <section className="update-notice" role="alert" aria-label="Your settings file can't be read">
      <div className="update-text">
        <b>Your settings file can't be read</b>
        <span>
          Progressor is using the default settings for now, and won't save over the file. A copy is kept in{" "}
          <code className="update-command">{problem.backup}</code>. Ask your AI to fix it, or reset all settings in Settings to start again.
        </span>
      </div>
    </section>
  );
}
