<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

### Imagens Landsat sem credenciais

A operação `landsat` de `POST /v1/gee/car/stream` usa o catálogo público
[STAC do INPE](https://data.inpe.br/docs/stac/), coleção `landsat-2`, e lê somente
as regiões necessárias dos GeoTIFFs por HTTP Range. Não usa Earth Engine,
token do provedor, URLs assinadas ou cadastro externo. A autorização de acesso
à fazenda e à funcionalidade continua sendo a mesma das outras operações.

O intervalo deve começar no primeiro dia do mês e terminar no primeiro dia
do mês seguinte (exclusivo), a partir de janeiro de 1985. A imagem é uma mediana
RGB das cenas com cobertura de nuvens menor que 20%, após mascarar nuvens,
sombras, neve, saturação e pixels sem dados. A composição fica recortada ao
polígono, em grade UTM de 30 m. A resposta inclui PNG, GeoTIFF RGB em data URLs,
datas das cenas utilizadas, sensores e percentual de pixels válidos na área.
O GeoTIFF contém cores para visualização, e não bandas de reflectância para análise.

Para execução local, `python3` deve estar no PATH:

```sh
python3 -m pip install -r gee/requirements.txt
python3 -m unittest discover -s gee -p 'test_landsat.py' -v
npm test -- --runInBand src/gee
```

O Dockerfile instala NumPy, Rasterio/GDAL e Pillow pelos pacotes nativos do
Alpine. A consulta permite até 64 cenas e 3 milhões de pixels, no máximo
10.000 pixels por dimensão, GeoTIFF de até 32 MB e execução de até 10 minutos.
Áreas sem pixels válidos retornam erro com sugestão de escolher outro mês.
As cenas utilizadas são registradas nos metadados do GeoTIFF. Não há cache
persistente; processamento e tráfego utilizam a infraestrutura da aplicação.

### E2E database safety

The `npm run test:e2e` runner refuses unsafe databases by design.

Set these env vars before running E2E:

1. `TEST_DATABASE_URL` must use a database name ending with `_test` (example: `landwatch_test`).
2. `TEST_DATABASE_HOST_ALLOWLIST` must include only test/local hosts (example: `localhost,127.0.0.1`).

If `TEST_DATABASE_URL` points to staging/prod or does not end with `_test`, the command fails intentionally.

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
