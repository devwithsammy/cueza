export default `<!doctype html>
<html lang="en">
<body style="margin:0;background:#0a0b0d;font-family:Arial,sans-serif;color:#e6e8eb">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0b0d">
    <tr>
      <td align="center" style="padding:32px 16px">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" bgcolor="#14171b" style="width:100%;max-width:560px;background:#14171b;border:1px solid #252a31;border-radius:16px">

          <!-- Header -->
          <tr>
            <td bgcolor="#146046" style="padding:18px 28px;background:#146046;border-radius:15px 15px 0 0;font-family:Georgia,serif;font-size:20px;font-weight:bold">
              <a href="{{appUrl}}" style="color:#ecdcb6;text-decoration:none">{{appName}}</a>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:28px 28px 8px;font-size:12px;font-weight:bold;letter-spacing:2px;color:#cfaa62">
              RESET YOUR PASSWORD
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px;font-family:Georgia,serif;font-size:26px;line-height:1.3;font-weight:bold;color:#e6e8eb">
              Let’s get you back in, {{username}}.
            </td>
          </tr>
          <tr>
            <td style="padding:14px 28px 0;font-size:16px;line-height:1.6;color:#a3abb5">
              We received a request to reset your {{appName}} password. Choose a new one with the button below. You’ll be signed out on all your devices.
            </td>
          </tr>

          <!-- CTA -->
          <tr>
            <td style="padding:24px 28px">
              <a href="{{resetUrl}}" style="display:inline-block;background:#b8934a;color:#0a0b0d;border-radius:12px;padding:13px 24px;font-size:16px;font-weight:bold;text-decoration:none">
                Choose a new password
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 24px;font-size:13px;line-height:1.5;color:#a3abb5">
              Button not working? Paste this link into your browser:<br>
              <a href="{{resetUrl}}" style="color:#cfaa62;word-break:break-all">{{resetUrl}}</a>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:18px 28px 24px;border-top:1px solid #252a31;font-size:12px;line-height:1.5;color:#a3abb5">
              This link expires in {{expiresIn}} and works once. If you didn’t ask for this, ignore this email and your password stays the same.<br><br>
              © {{year}} {{appName}}
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

export const text = `Let’s get you back in, {{username}}.

We received a request to reset your {{appName}} password. Choose a new one here:
{{resetUrl}}

You’ll be signed out on all your devices.
This link expires in {{expiresIn}} and works once.
If you didn’t ask for this, ignore this email and your password stays the same.`;
