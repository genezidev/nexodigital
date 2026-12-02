"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Field, FormError, PasswordInput, describedBy } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api/client";
import { changePasswordSchema } from "@/lib/schemas";

type Values = z.infer<typeof changePasswordSchema>;

function SignOutButton() {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => {
        void api.logout().finally(() => window.location.assign("/login"));
      }}
    >
      Sair
    </Button>
  );
}

/** Troca obrigatoria da senha temporaria. Com a senha vencida so resta sair e pedir outra. */
export function ForcedPasswordForm({ expired }: { expired: boolean }) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: "", password: "", confirm: "" } });

  if (expired) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm" role="alert">
          A senha temporária venceu. Peça outra à agência.
        </p>
        <SignOutButton />
      </div>
    );
  }

  async function onSubmit(values: Values) {
    setFormError(null);
    try {
      await api.changePassword({ currentPassword: values.currentPassword, newPassword: values.password });
      window.location.assign("/");
    } catch (error) {
      if (error instanceof ApiError && error.code === "INVALID_PASSWORD") setError("currentPassword", { message: "A senha temporária está incorreta." });
      else setFormError(error instanceof ApiError ? error.message : "Não foi possível salvar a senha. Tente novamente.");
    }
  }

  const fields = [
    { id: "current-password", name: "currentPassword", label: "Senha temporária", auto: "current-password", hint: undefined },
    { id: "new-password", name: "password", label: "Nova senha", auto: "new-password", hint: "Mínimo de 12 caracteres." },
    { id: "confirm-password", name: "confirm", label: "Repita a nova senha", auto: "new-password", hint: undefined },
  ] as const;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5" aria-label="Criar a sua senha">
      <FormError message={formError} />
      {fields.map((f) => (
        <Field key={f.id} id={f.id} label={f.label} hint={f.hint} error={errors[f.name]?.message}>
          <PasswordInput
            id={f.id}
            autoComplete={f.auto}
            aria-invalid={errors[f.name] ? true : undefined}
            aria-describedby={describedBy(f.id, errors[f.name]?.message, f.hint ? "hint" : undefined)}
            {...register(f.name)}
          />
        </Field>
      ))}
      <Button type="submit" variant="brand" disabled={isSubmitting} className="w-full">
        {isSubmitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {isSubmitting ? "Salvando…" : "Salvar minha senha"}
      </Button>
      <SignOutButton />
    </form>
  );
}
