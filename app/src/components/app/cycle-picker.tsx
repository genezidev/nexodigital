"use client";

import { useRouter } from "next/navigation";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

/** Seletor de ciclo que ja aplica ao trocar. */
export function CyclePicker({ basePath, clientId, value, options }: { basePath: string; clientId?: string; value: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  return (
    <div className="mb-4 flex max-w-xs flex-col gap-2">
      <Label htmlFor="cycle-picker">Ciclo</Label>
      <NativeSelect
        id="cycle-picker"
        value={value}
        onChange={(e) => {
          const p = new URLSearchParams(clientId ? { client: clientId } : {});
          p.set("cycle", e.target.value);
          router.push(`${basePath}?${p}`);
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
