import { useCallback, useState } from "react";
import type * as z from "zod";

import { useFieldRegistry } from "@/components/ui/field";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { issueText } from "@/lib/validation";

/** A refusal per field name; a line's field is `<line key>.<field>`. */
export type FormErrors<K extends string = string> = Partial<Record<K, string>>;

/**
 * A form's one state path for refusals: each shows under its field (a Field
 * with that `name`) and clears as the field is corrected. `check` runs the
 * form's zod schema, so limits, "is required" and their messages come from it
 * alone; `refuse` is for what only the form knows (a picker left empty).
 * Pass `fields` to the FormDialogShell, so a refusal focuses its field.
 */
export function useFormErrors<K extends string = string>() {
  const fields = useFieldRegistry();
  const [errors, setErrors] = useState<FormErrors<K>>({});

  const clear = useCallback(
    (key: K) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current)),
    [],
  );
  const reset = useCallback(() => setErrors({}), []);

  /** Shows these refusals (only these) and focuses the first; true when there is one. */
  const refuse = (refused: FormErrors<K>): boolean => {
    setErrors(refused);
    if (!Object.values(refused).some(Boolean)) return false;
    fields.focusFirstInvalid(refused);
    return true;
  };

  /**
   * The values as the schema parses them, or undefined once its refusals are
   * shown. `also` adds what only the form knows (a picker left empty), so
   * every refusal shows at once; `name` turns an issue's path ("items.0.quantity")
   * into the field showing it when the form names fields otherwise. A refusal
   * no field of the form shows (no Field by that name) is said in a toast as well.
   */
  const check = <S extends z.ZodTypeAny>(
    schema: S,
    values: z.input<S>,
    { also = {}, name = (path: string) => path }: { also?: FormErrors<K>; name?: (path: string) => string } = {},
  ): z.output<S> | undefined => {
    const result = schema.safeParse(values);
    const refused: Record<string, string> = {};
    for (const [key, message] of Object.entries(also)) if (message) refused[key] = message as string;
    if (result.success && Object.keys(refused).length === 0) {
      setErrors({});
      return result.data;
    }
    for (const issue of result.success ? [] : result.error.issues) {
      const key = name(issue.path.join("."));
      refused[key] ??= issueText(issue);
    }
    setErrors(refused as FormErrors<K>);
    fields.focusFirstInvalid(refused);
    const unshown = Object.entries(refused).find(([key]) => !fields.has(key));
    if (unshown) toast({ title: t("Couldn't save changes"), description: unshown[1], variant: "destructive" });
    return undefined;
  };

  return { fields, errors, clear, reset, refuse, check };
}
