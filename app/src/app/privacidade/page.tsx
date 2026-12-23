import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { BrandLogo } from "@/components/app/brand";

// Aviso de privacidade (LGPD, spec 0013). Publico. Mudou o que o sistema guarda ou por quanto tempo, muda aqui e a data.
// O e-mail de contato vem de PRIVACY_EMAIL, no ambiente do servidor: nao fica no codigo.
export const metadata: Metadata = { title: "Privacidade" };

async function Contact() {
  await connection();
  const email = process.env.PRIVACY_EMAIL?.trim();
  return email ? (
    <a className="underline underline-offset-4" href={`mailto:${email}`}>
      {email}
    </a>
  ) : (
    <span>fale com quem cuida da sua conta na Nexo Digital</span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc pl-5">
    {items.map((i) => (
      <li key={i}>{i}</li>
    ))}
  </ul>
);

export default function PrivacyPage() {
  return (
    <main id="conteudo" className="mx-auto flex max-w-2xl flex-col gap-8 px-6 py-12 text-sm leading-relaxed">
      <header className="flex flex-col gap-4">
        <BrandLogo />
        <h1 className="text-2xl font-bold">Privacidade dos seus dados</h1>
        <p className="text-muted-foreground">Última atualização: 23/12/2026.</p>
      </header>
      <Section title="Quem é responsável">
        <p>Nexo Digital, CNPJ 60.297.147/0001-17.</p>
        <p>
          Dúvidas e pedidos sobre os seus dados:{" "}
          <Suspense fallback={null}>
            <Contact />
          </Suspense>
          .
        </p>
      </Section>
      <Section title="O que guardamos">
        <List
          items={[
            "Nome e e-mail de quem tem acesso, e a senha embaralhada (ninguém consegue lê-la).",
            "Nome da empresa cliente e do seu contato.",
            "Registros de acesso: data, endereço de internet (IP) e tipo de aparelho.",
            "O que é feito no sistema: aprovações, comentários, reuniões, avisos e histórico de ações.",
            "Cobranças, pagamentos registrados, contratos e relatórios do serviço.",
          ]}
        />
      </Section>
      <Section title="Para que usamos">
        <p>Para prestar o serviço contratado (executar o contrato), cumprir obrigações legais e fiscais e proteger as contas e o sistema. Não vendemos dados nem os usamos para propaganda.</p>
      </Section>
      <Section title="Com quem compartilhamos">
        <p>Só com quem faz o sistema funcionar. Alguns desses serviços ficam fora do Brasil, inclusive nos Estados Unidos:</p>
        <List
          items={[
            "o provedor do servidor onde o sistema roda;",
            "Cloudflare, para a cópia de segurança;",
            "Resend, para o envio dos e-mails;",
            "o serviço de notificação do seu navegador (Google, Apple ou Mozilla), se você ativar os avisos;",
            "Instagram, só quando você abre a prévia de uma publicação.",
          ]}
        />
      </Section>
      <Section title="Por quanto tempo">
        <List
          items={[
            "Dados da conta e do trabalho: enquanto o contrato estiver ativo.",
            "Depois do fim do contrato, ou a seu pedido, apagamos o que não precisarmos guardar por lei.",
            "Registros financeiros e contratos: até 5 anos, por obrigação legal.",
            "Cópias de segurança: até 14 dias no servidor e até 90 dias na cópia externa.",
          ]}
        />
      </Section>
      <Section title="Seus direitos">
        <p>Pela Lei Geral de Proteção de Dados (Lei 13.709/2018) você pode pedir para confirmar e ver os seus dados, corrigir, apagar, receber uma cópia, saber com quem são compartilhados e retirar um consentimento. Respondemos em até 15 dias.</p>
        <p>Quem tem acesso ao sistema baixa uma cópia dos próprios dados em Perfil. Se não ficar satisfeito com a resposta, você pode procurar a Autoridade Nacional de Proteção de Dados (ANPD).</p>
      </Section>
      <Section title="Cookies">
        <p>Usamos só os necessários: para manter você conectado e lembrar suas preferências. Não há cookies de propaganda.</p>
      </Section>
      <Section title="Segurança">
        <p>A conexão é criptografada, cada empresa só enxerga os próprios dados e há cópia de segurança diária. Se houver um incidente que possa prejudicar você, avisaremos você e a ANPD.</p>
      </Section>
      <p>
        <Link className="underline underline-offset-4" href="/login">
          Voltar para o Nexo
        </Link>
      </p>
    </main>
  );
}
