import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LoginForm } from '@/components/login-form';

vi.mock('@/services/phone-auth', () => ({
  phoneAuthService: { sendOTP: vi.fn(), verifyOTP: vi.fn() },
}));

describe('auth form validation regression', () => {
  afterEach(() => cleanup());

  it('LoginForm rejects invalid phone before sending OTP', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <LoginForm />
      </MemoryRouter>
    );
    await user.click(screen.getByRole('tab', { name: /^phone$/i }));
    await user.click(screen.getByRole('button', { name: /send otp|get otp/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/phone number is required/i);
  });

});
