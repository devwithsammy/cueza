import { config } from '../../config';
import {
  compiledTemplates,
  type GlobalTemplateContext,
  type TemplateContexts,
  type TemplateKey,
} from './compiled-templates';
import { createEmailSender, type EmailSender } from './email.sender';

export interface SendEmailInput<K extends TemplateKey> {
  to: string;
  subject: string;
  templateKey: K;
  context: TemplateContexts[K];
  headers?: Record<string, string>;
}

export interface MailerConfig {
  appName: string;
  appUrl: string;
}

/**
 * Renders a Handlebars template and hands it to the configured EmailSender.
 * Send failures are re-thrown, so each caller decides what a failed email means.
 */
export class MailerService {
  constructor(
    private readonly sender: EmailSender,
    private readonly config: MailerConfig,
  ) {}

  private getGlobalContext(): GlobalTemplateContext {
    return { ...this.config, year: new Date().getFullYear() };
  }

  render<K extends TemplateKey>(
    templateKey: K,
    context: TemplateContexts[K],
  ): { html: string; text: string } {
    const template = compiledTemplates[templateKey];
    const fullContext = { ...this.getGlobalContext(), ...context };
    return {
      html: template.html(fullContext),
      text: template.text(fullContext),
    };
  }

  async sendMail<K extends TemplateKey>(
    input: SendEmailInput<K>,
  ): Promise<void> {
    const { to, subject, templateKey, context, headers } = input;
    const { html, text } = this.render(templateKey, context);
    await this.sender.send({
      to,
      subject,
      html,
      text,
      ...(headers ? { headers } : {}),
    });
  }
}

export const mailer = new MailerService(createEmailSender(), {
  appName: 'Tamatsuki',
  appUrl: config.appUrl,
});
