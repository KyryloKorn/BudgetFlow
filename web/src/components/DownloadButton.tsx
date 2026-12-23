import { useState } from "react";
import { downloadFile, messageOf } from "../lib/api.ts";
import { Button, useNotify } from "./ui.tsx";

interface Props {
  path: string;
  fileName: string;
  children: string;
}

export function DownloadButton({ path, fileName, children }: Props) {
  const notify = useNotify();
  const [isBusy, setIsBusy] = useState(false);
  return (
    <Button
      look="secondary"
      icon="download"
      isBusy={isBusy}
      onClick={async () => {
        setIsBusy(true);
        try {
          await downloadFile(path, fileName);
        } catch (problem) {
          notify(messageOf(problem), "bad");
        }
        setIsBusy(false);
      }}
    >
      {children}
    </Button>
  );
}
