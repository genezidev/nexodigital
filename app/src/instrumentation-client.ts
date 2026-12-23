// Roda no navegador antes do app. O Zod testa se pode gerar codigo (`new Function`); a CSP barra e registra um bloqueio,
// entao o teste e desligado e a validacao roda sem gerar codigo.
import { z } from "zod";

z.config({ jitless: true });
