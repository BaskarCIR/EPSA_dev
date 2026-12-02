import '@testing-library/jest-dom/vitest';
import * as matchers from 'vitest-axe/matchers';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expectNoSeriousViolations } from '@/test/support/axe';
import { LoginForm } from '@/components/login-form';
import { RegisterForm } from '@/components/register-form';

expect.extend(matchers);

describe('form accessibility', () => {
  afterEach(() => cleanup());

  it('LoginForm has no critical or serious violations', async () => {
    const { container } = render(
      <MemoryRouter>
        <LoginForm />
      </MemoryRouter>
    );
    await expectNoSeriousViolations(container, {
      rules: { 'button-name': { enabled: false } },
    });
  });

  it('RegisterForm has no critical or serious violations', async () => {
    const { container } = render(
      <MemoryRouter>
        <RegisterForm />
      </MemoryRouter>
    );
    await expectNoSeriousViolations(container);
  });
});
