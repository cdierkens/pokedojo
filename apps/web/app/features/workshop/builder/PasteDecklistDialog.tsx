import { parseDecklist } from "@pokedojo/logic";
import { Button, Callout, Dialog, Field, Textarea } from "@pokedojo/ui";
import { useEffect, useState } from "react";

export interface PasteDecklistDialogProps {
  readonly initialText: string;
  readonly onImport: (text: string) => void;
  readonly onOpenChange: (open: boolean) => void;
  readonly open: boolean;
}

export function PasteDecklistDialog({ initialText, onImport, onOpenChange, open }: PasteDecklistDialogProps) {
  const [text, setText] = useState(initialText);
  const [errors, setErrors] = useState<readonly string[]>([]);

  useEffect(() => {
    if (open) {
      setText(initialText);
      setErrors([]);
    }
  }, [initialText, open]);

  const submit = () => {
    const parsed = parseDecklist(text);
    if (parsed.errors.length > 0) {
      setErrors(parsed.errors.map((error) => `Line ${error.line}: ${error.message}`));
      return;
    }
    onImport(text);
    onOpenChange(false);
  };

  return (
    <Dialog
      description="Paste a TCG Live deck export. It fills the builder draft — save when you're happy with it."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} type="button" variant="outline">
            Cancel
          </Button>
          <Button onClick={submit} type="button">
            Use this list
          </Button>
        </>
      }
      onOpenChange={onOpenChange}
      open={open}
      size="lg"
      title="Paste TCG Live list"
    >
      <div className="space-y-4">
        <Field htmlFor="paste-decklist-text" label="Decklist">
          <Textarea
            className="font-mono"
            id="paste-decklist-text"
            onChange={(event) => setText(event.target.value)}
            rows={12}
            value={text}
          />
        </Field>
        {errors.length > 0 ? (
          <Callout title="Couldn't read that list" variant="critical">
            <ul className="list-disc space-y-1 pl-5">
              {errors.map((error, index) => (
                <li key={`${error}-${index}`}>{error}</li>
              ))}
            </ul>
          </Callout>
        ) : null}
      </div>
    </Dialog>
  );
}
