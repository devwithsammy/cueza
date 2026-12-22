import Handlebars from 'handlebars';
import RESET_PASSWORD_TEMPLATE, {
  text as RESET_PASSWORD_TEXT,
} from './template/reset-password.template';
import VERIFY_EMAIL_TEMPLATE, {
  text as VERIFY_EMAIL_TEXT,
} from './template/verify-email.template';

/** Variables every template receives from MailerService, on top of its own context. */
export interface GlobalTemplateContext {
  appName: string;
  appUrl: string;
  year: number;
}

/** Per-template context, so `sendMail` is type-checked against what each template uses. */
export interface TemplateContexts {
  'verify-email': {
    username: string;
    verifyUrl: string;
    expiresIn: string;
  };
  'reset-password': {
    username: string;
    resetUrl: string;
    expiresIn: string;
  };
}

export type TemplateKey = keyof TemplateContexts;

const templates: Record<TemplateKey, { html: string; text: string }> = {
  'verify-email': { html: VERIFY_EMAIL_TEMPLATE, text: VERIFY_EMAIL_TEXT },
  'reset-password': {
    html: RESET_PASSWORD_TEMPLATE,
    text: RESET_PASSWORD_TEXT,
  },
};

type CompiledTemplate = ReturnType<typeof Handlebars.compile>;

// Compile every template once at startup. `strict` makes a missing variable throw instead of
// silently rendering blank; HTML output is escaped by Handlebars, plain text is not.
export const compiledTemplates = Object.fromEntries(
  Object.entries(templates).map(([key, template]) => [
    key,
    {
      html: Handlebars.compile(template.html, { strict: true }),
      text: Handlebars.compile(template.text, { strict: true, noEscape: true }),
    },
  ]),
) as Record<TemplateKey, { html: CompiledTemplate; text: CompiledTemplate }>;
