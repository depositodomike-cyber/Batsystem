// POST /ai/vault/extrair: texto de PDF/DOCX das pastas conectadas do
// computador, para o Repositório mostrar e indexar o arquivo (só leitura).
import { BadRequestException } from '@nestjs/common';
import { TEXTO_MAXIMO_EXTRACAO, VaultController } from './vault.controller';
import { extrairTexto } from '@/ai/analise/extrair-texto';

jest.mock('@/ai/analise/extrair-texto', () => ({
  extrairTexto: jest.fn(),
}));

const extrair = extrairTexto as jest.MockedFunction<typeof extrairTexto>;

function arquivo(nome: string, conteudo = 'x') {
  const buffer = Buffer.from(conteudo);
  return { originalname: nome, buffer, size: buffer.length };
}

describe('POST /ai/vault/extrair', () => {
  const controller = new VaultController({} as never, {} as never);

  beforeEach(() => extrair.mockReset());

  it('extrai o texto de PDF e DOCX', async () => {
    extrair.mockResolvedValue('Conteúdo do relatório');
    await expect(controller.extrair(arquivo('Relatório.PDF'))).resolves.toEqual({
      texto: 'Conteúdo do relatório',
      truncado: false,
    });
    await expect(controller.extrair(arquivo('ata.docx'))).resolves.toMatchObject({
      texto: 'Conteúdo do relatório',
    });
    expect(extrair).toHaveBeenCalledTimes(2);
  });

  it('recusa formatos que o navegador lê sozinho ou que não são suportados', async () => {
    for (const nome of ['nota.md', 'dados.csv', 'antigo.doc', 'app.exe', 'semextensao']) {
      await expect(controller.extrair(arquivo(nome))).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(extrair).not.toHaveBeenCalled();
  });

  it('recusa envio vazio', async () => {
    await expect(controller.extrair(undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.extrair(arquivo('a.pdf', ''))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('corta o texto no limite que cabe numa nota do /sync/batch', async () => {
    extrair.mockResolvedValue('a'.repeat(TEXTO_MAXIMO_EXTRACAO + 10));
    const r = await controller.extrair(arquivo('grande.pdf'));
    expect(r.texto).toHaveLength(TEXTO_MAXIMO_EXTRACAO);
    expect(r.truncado).toBe(true);
  });

  it('erro do parser vira 400 sem vazar detalhes', async () => {
    extrair.mockRejectedValue(new Error('pdfjs: stack interna'));
    await expect(controller.extrair(arquivo('ruim.pdf'))).rejects.toThrow(
      'Não foi possível ler o texto deste arquivo.',
    );
  });
});
