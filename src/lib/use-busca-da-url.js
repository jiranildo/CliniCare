import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/** Estado de uma tela que o endereço pode preencher, como ?busca=Ana. Vale também se a tela já estiver aberta. */
export function useEstadoDaUrl(nome, inicial = '') {
  const { search, key } = useLocation();
  const daUrl = new URLSearchParams(search).get(nome);
  const [valor, setValor] = useState(daUrl || inicial);
  useEffect(() => {
    if (daUrl) setValor(daUrl);
  }, [daUrl, key]);
  return [valor, setValor];
}
