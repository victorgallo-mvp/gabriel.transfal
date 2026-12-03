import { useState } from 'react';
import { useSessao } from '../sessao.jsx';
import { Aviso } from '../componentes/comuns.jsx';

export default function Login() {
  const { entrar } = useSessao();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (evento) => {
    evento.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      await entrar(email, senha);
    } catch (e) {
      setErro(e.message);
      setEnviando(false);
    }
  };

  return (
    <div className="login">
      <form className="cartao login-cartao" onSubmit={enviar}>
        <span className="logo">potentia</span>
        <h1>Checklist de Frota</h1>
        <p className="suave">Vistoria mensal e ordens de serviço da frota.</p>
        <label>E-mail
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>Senha
          <input type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
        </label>
        <Aviso>{erro}</Aviso>
        <button className="botao botao-primario botao-grande" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}
