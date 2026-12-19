import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

type MerchantContact = {
  name: string;
  email: string | null;
  whatsappPhone: string | null;
  externalNotificationsConsent: boolean;
};

type MerchantEvent = { title: string; message: string };

@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async sendTestEmail(to: string, shopName: string): Promise<{ accepted: boolean; id?: string }> {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    const from = this.config.get<string>('RESEND_FROM_EMAIL');
    if (!apiKey || !from) {
      throw new ServiceUnavailableException('Resend n’est pas configuré : vérifiez RESEND_API_KEY et RESEND_FROM_EMAIL côté backend.');
    }

    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject: 'SuguBa — Test de notification e-mail',
          html: '<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>Votre adresse e-mail fonctionne</h2><p>Bonjour,</p><p>Ceci est un e-mail de test envoyé par SuguBa pour vérifier l’adresse de contact de la boutique <strong>' + this.escapeHtml(shopName) + '</strong>.</p><p>Aucune donnée ni aucun statut de votre boutique n’a été modifié.</p></div>',
        }),
      });
    } catch {
      throw new ServiceUnavailableException('Impossible de joindre le service Resend. Réessayez plus tard.');
    }

    const payload = await response.json().catch(() => ({})) as { id?: string; message?: string };
    if (!response.ok) {
      this.logger.warn('Resend a refusé l’e-mail de test (HTTP ' + response.status + ').');
      throw new BadGatewayException(
        'Resend a refusé l’envoi (HTTP ' + response.status + '). ' +
        (payload.message || 'Vérifiez le domaine expéditeur et les destinataires autorisés dans Resend.'),
      );
    }
    return { accepted: true, id: payload.id };
  }

  async sendMerchantUpdate(contact: MerchantContact, event: MerchantEvent): Promise<void> {
    if (!contact.externalNotificationsConsent) return;

    const settings = await this.prisma.platformNotificationSettings.findUnique({
      where: { id: 'default' },
      select: { emailEnabled: true, whatsappEnabled: true },
    }).catch((error: unknown) => {
      this.logger.warn('Impossible de lire les préférences globales de notification.', error instanceof Error ? error.message : String(error));
      return null;
    });
    if (!settings) return;

    const tasks: Promise<void>[] = [];
    if (settings.emailEnabled && contact.email && this.config.get<string>('RESEND_API_KEY') && this.config.get<string>('RESEND_FROM_EMAIL')) {
      tasks.push(this.sendEmail(contact.email, event));
    }
    if (settings.whatsappEnabled && contact.whatsappPhone && this.config.get<string>('WHATSAPP_ACCESS_TOKEN') && this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID') && this.config.get<string>('WHATSAPP_TEMPLATE_NAME')) {
      tasks.push(this.sendWhatsApp(contact.whatsappPhone, contact.name, event));
    }
    await Promise.all(tasks);
  }

  private async sendEmail(to: string, event: MerchantEvent): Promise<void> {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + this.config.get<string>('RESEND_API_KEY'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.config.get<string>('RESEND_FROM_EMAIL'),
          to: [to],
          subject: 'SuguBa — ' + event.title,
          html: '<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>' + this.escapeHtml(event.title) + '</h2><p>' + this.escapeHtml(event.message) + '</p><p>Connectez-vous à votre espace marchand SuguBa pour consulter votre dossier.</p></div>',
        }),
      });
      if (!response.ok) throw new Error('Resend HTTP ' + response.status + ': ' + (await response.text()).slice(0, 300));
    } catch (error) {
      this.logger.warn('Échec de l’envoi de l’e-mail marchand.', error instanceof Error ? error.message : String(error));
    }
  }

  private async sendWhatsApp(to: string, merchantName: string, event: MerchantEvent): Promise<void> {
    try {
      const phoneNumberId = this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID');
      const token = this.config.get<string>('WHATSAPP_ACCESS_TOKEN');
      const templateName = this.config.get<string>('WHATSAPP_TEMPLATE_NAME');
      const language = this.config.get<string>('WHATSAPP_TEMPLATE_LANGUAGE') || 'fr';
      const response = await fetch('https://graph.facebook.com/v22.0/' + phoneNumberId + '/messages', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: to.replace(/[^0-9]/g, ''),
          type: 'template',
          template: {
            name: templateName,
            language: { code: language },
            components: [{
              type: 'body',
              parameters: [
                { type: 'text', text: merchantName.slice(0, 100) },
                { type: 'text', text: event.title.slice(0, 100) },
                { type: 'text', text: event.message.slice(0, 900) },
              ],
            }],
          },
        }),
      });
      if (!response.ok) throw new Error('WhatsApp Cloud API HTTP ' + response.status + ': ' + (await response.text()).slice(0, 300));
    } catch (error) {
      this.logger.warn('Échec de l’envoi WhatsApp marchand.', error instanceof Error ? error.message : String(error));
    }
  }

  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] || character);
  }
}
