import { Resend } from 'resend';

// Initialize Resend client if API key is provided in environment variables
const resendApiKey = process.env.RESEND_API_KEY;
export const resend = resendApiKey ? new Resend(resendApiKey) : null;

export interface SendVerificationEmailResult {
  sent: boolean;
  messageId?: string;
  error?: string;
  isSimulated: boolean;
}

/**
 * Sends a 6-digit email verification code using Resend.
 * If RESEND_API_KEY is not configured or in development mode,
 * simulates email delivery gracefully and provides simulation code in server logs.
 */
export async function sendVerificationEmail(params: {
  to: string;
  code: string;
  displayName?: string;
}): Promise<SendVerificationEmailResult> {
  const { to, code, displayName } = params;

  if (!resend) {
    console.log(`[Email Simulation] RESEND_API_KEY not configured. Verification code for ${to}: ${code}`);
    return {
      sent: true,
      isSimulated: true,
    };
  }

  const fromEmail = process.env.RESEND_FROM_EMAIL || 'Unimous <onboarding@resend.dev>';

  try {
    const data = await resend.emails.send({
      from: fromEmail,
      to: [to],
      subject: `Your Unimous Verification Code: ${code}`,
      html: `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Unimous Verification Code</title>
          </head>
          <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #12110D; color: #ECE8DC; margin: 0; padding: 40px 20px;">
            <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 480px; background-color: #1A1915; border: 1px solid #2D2A24; border-radius: 6px; padding: 36px 32px; box-shadow: 0 4px 20px rgba(0,0,0,0.5);">
              <tr>
                <td align="center" style="padding-bottom: 24px;">
                  <h1 style="font-family: Georgia, serif; font-size: 32px; font-weight: normal; color: #ECE8DC; margin: 0; letter-spacing: -0.5px;">Unimous</h1>
                  <p style="font-family: monospace; font-size: 11px; text-transform: uppercase; color: #E5B54F; margin: 6px 0 0; letter-spacing: 1.5px;">Private • Anonymous • Ephemeral</p>
                </td>
              </tr>
              <tr>
                <td style="color: #ECE8DC; font-size: 14px; line-height: 1.6; padding-bottom: 20px;">
                  Hello${displayName ? ` <strong>${displayName}</strong>` : ''},<br><br>
                  Thank you for registering with Unimous. Enter the 6-digit confirmation code below to verify your email address and activate host permissions:
                </td>
              </tr>
              <tr>
                <td align="center" style="padding: 16px 0 24px;">
                  <div style="background-color: #12110D; border: 1px solid #E5B54F; border-radius: 4px; padding: 16px 28px; display: inline-block;">
                    <span style="font-family: monospace; font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #E5B54F;">${code}</span>
                  </div>
                </td>
              </tr>
              <tr>
                <td style="color: #A8A497; font-size: 12px; line-height: 1.5; padding-bottom: 24px; border-bottom: 1px solid #2D2A24;">
                  This verification code will expire in <strong>15 minutes</strong>. If you did not sign up for Unimous, please disregard this email.
                </td>
              </tr>
              <tr>
                <td align="center" style="padding-top: 20px; color: #6D685E; font-size: 11px; font-family: monospace;">
                  &copy; ${new Date().getFullYear()} Unimous. All rights reserved.
                </td>
              </tr>
            </table>
          </body>
        </html>
      `,
    });

    console.log(`[Resend] Successfully dispatched verification email to ${to}. ID:`, data.data?.id);
    return {
      sent: true,
      messageId: data.data?.id,
      isSimulated: false,
    };
  } catch (err: any) {
    console.error('[Resend Error] Failed to send verification email:', err?.message || err);
    return {
      sent: false,
      error: err?.message || 'Failed to dispatch email via Resend',
      isSimulated: true,
    };
  }
}
