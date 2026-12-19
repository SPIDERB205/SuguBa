import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class ResendEmailOtpProvider {
  private readonly logger = new Logger(ResendEmailOtpProvider.name);

  async sendVerificationCode(to: string, code: string): Promise<void> {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !from) {
      throw new ServiceUnavailableException('Le service e-mail de vérification n’est pas configuré.');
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
          subject: 'SuguBa — Code de vérification',
          html: '<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>Vérification de votre adresse e-mail</h2><p>Votre code de vérification SuguBa :</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">' + code + '</p><p>Ce code expire dans 5 minutes et ne peut être utilisé qu’une seule fois. Si vous n’avez pas demandé ce code, ignorez cet e-mail.</p></div>',
        }),
      });
    } catch (error) {
      this.logger.warn(`Resend OTP réseau indisponible: ${error instanceof Error ? error.message : String(error)}`);
      throw new ServiceUnavailableException('Impossible d’envoyer le code de vérification pour le moment.');
    }

    if (!response.ok) {
      const details = (await response.text().catch(() => '')).slice(0, 300);
      this.logger.warn(`Resend a refusé l’envoi OTP (HTTP ${response.status})${details ? `: ${details}` : '.'}`);
      throw new ServiceUnavailableException('Impossible d’envoyer le code de vérification pour le moment.');
    }
  }
}
