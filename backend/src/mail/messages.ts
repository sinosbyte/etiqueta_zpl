/** The texts of the e-mails (plain text), in the language of the screen that asked; Portuguese unless 'en'. */

export type MailLang = 'pt-BR' | 'en';

export const RESET_TTL_MINUTES = 60;
export const VERIFY_TTL_HOURS = 48;

export function resetPasswordMail(lang: MailLang, username: string, link: string): { subject: string; text: string } {
  if (lang === 'en') {
    return {
      subject: 'Reset your ZPL Designer password',
      text: `Hello, ${username}.\n\n`
        + `We received a request to reset the password of your ZPL Designer account. To choose a new password, open the link below within ${RESET_TTL_MINUTES} minutes:\n\n`
        + `${link}\n\n`
        + 'If you did not ask for it, ignore this e-mail: your password stays the same.\n',
    };
  }
  return {
    subject: 'Redefinição de senha do ZPL Designer',
    text: `Olá, ${username}.\n\n`
      + `Recebemos um pedido para redefinir a senha da sua conta no ZPL Designer. Para criar uma senha nova, abra o link abaixo em até ${RESET_TTL_MINUTES} minutos:\n\n`
      + `${link}\n\n`
      + 'Se você não fez esse pedido, ignore este e-mail: a sua senha continua a mesma.\n',
  };
}

export function verifyEmailMail(lang: MailLang, username: string, link: string): { subject: string; text: string } {
  if (lang === 'en') {
    return {
      subject: 'Confirm your e-mail in ZPL Designer',
      text: `Hello, ${username}.\n\n`
        + `To confirm this e-mail is yours, open the link below within ${VERIFY_TTL_HOURS} hours:\n\n`
        + `${link}\n\n`
        + 'With the e-mail confirmed, you can recover your password through it if you forget it. If you do not recognize this account, ignore this e-mail.\n',
    };
  }
  return {
    subject: 'Confirme seu e-mail no ZPL Designer',
    text: `Olá, ${username}.\n\n`
      + `Para confirmar que este e-mail é seu, abra o link abaixo em até ${VERIFY_TTL_HOURS} horas:\n\n`
      + `${link}\n\n`
      + 'Com o e-mail confirmado, você pode recuperar a senha por ele se esquecer. Se você não reconhece este cadastro, ignore este e-mail.\n',
  };
}
