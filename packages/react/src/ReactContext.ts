import { REACT_PROVIDER_TYPE, REACT_CONTEXT_TYPE, type Context } from '@my/shared';

export function createContext<T>(defaultValue: T): Context<T> {
  const context: Context<T> = {
    $$typeof: REACT_CONTEXT_TYPE,
    _currentValue: defaultValue,
    _defaultValue: defaultValue,
    _threadCount: 0,
    Provider: null as any,
    Consumer: null as any,
  };
  // Assign after creation to avoid the TDZ self-reference while the bookkeeping
  // object is being initialized.
  (context as any).Provider = {
    $$typeof: REACT_PROVIDER_TYPE,
    _context: context,
  };
  (context as any).Consumer = {
    $$typeof: REACT_CONTEXT_TYPE,
    _context: context,
  };
  return context;
}