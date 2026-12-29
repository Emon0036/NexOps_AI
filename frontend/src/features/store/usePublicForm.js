import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';

/** State for a short public form: values, field errors, and what happened after sending. */
export function usePublicForm(initial, send) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const set = (field) => (event) => setValues((v) => ({ ...v, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure('');
    setErrors({});
    try {
      setResult(await send(values));
      setValues(initial);
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFailure(message);
    }
    setBusy(false);
  }

  return { values, set, errors, failure, busy, result, submit, reset: () => setResult(null) };
}
