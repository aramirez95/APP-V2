-- Correos de notificaciones judiciales y de embargos encontrados en fuentes públicas (sitio del banco o, donde se indica,
-- respuestas del banco en expedientes de la Rama Judicial). Verificar con la entidad antes de enviar una orden.
-- Solo completa los bancos que todavía no tienen ningún correo, para no pisar lo que el despacho ya haya cargado.
-- Sin datos confirmados: Scotiabank Colpatria, Banco Pichincha, Santander de Negocios, Credifinanciera, Lulo Bank,
-- Citibank, J.P. Morgan y BTG Pactual.
update public.bancos b
   set correo_judicial = v.j,
       correo_embargos = v.e,
       observaciones = coalesce(b.observaciones, v.o)
  from (values
  ('Bancolombia', 'notificacijudicial@bancolombia.com.co', 'requerinf@bancolombia.com.co', 'Judicial: página oficial bancolombia.com/personas/documentos-legales/notificaciones. Embargos: según respuestas del banco en expedientes (Rama Judicial); exige correo institucional .gov y oficio adjunto.'),
  ('Banco Davivienda', 'notificacionesjudiciales@davivienda.com', 'notificacionesjudiciales@davivienda.com', 'Según respuestas del banco en expedientes judiciales (2021-2024): correo autorizado para recibir oficios de embargo. Las respuestas salen de embargos@davivienda.com.'),
  ('Banco de Bogotá', 'rjudicial@bancodebogota.com.co', null, 'Página de transparencia del banco (bancodebogota.com/transparencia): requerimientos judiciales. No se confirmó un correo aparte para embargos; PBX 332 00 32.'),
  ('BBVA Colombia', null, 'embargos.colombia@bbva.com', 'Según respuestas del banco en expedientes judiciales (2021-2024): buzón exclusivo para embargos y desembargos de productos de pasivo. Correo judicial no confirmado.'),
  ('Banco Popular', 'notificacionesjudicialesvjuridica@bancopopular.com.co', null, 'Sitio oficial del banco (canales de atención). No se confirmó un correo aparte para embargos.'),
  ('Banco de Occidente', 'djuridica@bancodeoccidente.com.co', null, 'Sitio oficial (Legal y Políticas) y certificado de existencia. No se confirmó un correo aparte para embargos.'),
  ('Banco Agrario de Colombia', 'notificacionesjudiciales@bancoagrario.gov.co', 'centraldeembargos@bancoagrario.gov.co', 'Sitio oficial del banco (bancoagrario.gov.co).'),
  ('Banco AV Villas', 'notificacionesjudiciales@bancoavvillas.com.co', null, 'Certificado de la Cámara de Comercio publicado por el banco. No se confirmó un correo aparte para embargos.'),
  ('Banco Caja Social', 'notificacionesjudiciales@fundaciongruposocial.co', 'embargosyrequerimientosexternosbancocajasocial@fundaciongruposocial.co', 'Sitio oficial. Otra página del banco menciona notificaciones@bancocajasocial.com y contactenos@bancocajasocial.com: confirmar por la Línea Amiga (#233).'),
  ('Banco Itaú', 'notificaciones.juridico@itau.co', null, 'Página de transparencia de Itaú. No se confirmó un correo aparte para embargos.'),
  ('Banco GNB Sudameris', 'jecortes@gnbsudameris.com.co', 'embargos@gnbsudameris.com.co', 'Sitio oficial del banco (transparencia e información de interés).'),
  ('Banco Falabella', 'notificacionjudicial@bancofalabella.com.co', 'notificacionesembargos@bancofalabella.com.co', 'Página oficial de información para clientes.'),
  ('Bancamía', 'notificacionesjud@bancamia.com.co', 'embargos@bancamia.com.co', 'Página oficial Trámites Judiciales (puede estar desactualizada). Procesos tributarios: notificacionesimpuestos@bancamia.com.co.'),
  ('Banco W', 'correspondenciabancow@bancow.com.co', 'embargos@bancow.com.co', 'Páginas oficiales del banco; algunas escriben el dominio sin .co: confirmar.'),
  ('Banco Finandina', 'notificacionesjudiciales@bancofinandina.com', null, 'Página oficial de canales de atención. No se confirmó un correo aparte para embargos.'),
  ('Banco Mundo Mujer', 'cumplimiento.normativo@bmm.com.co', null, 'Centro de ayuda oficial (buzón de notificaciones judiciales). No se confirmó un correo aparte para embargos.'),
  ('Banco Serfinanza', 'notificacionesjudiciales@bancoserfinanza.com', 'notificacionesjudiciales@bancoserfinanza.com', 'Página oficial de contacto: recibe órdenes de embargo, desembargo y requerimientos.'),
  ('Banco Cooperativo Coopcentral', 'coopcentral@coopcentral.com.co', null, 'Sitio oficial del banco y certificado de Cámara de Comercio (puede ser antiguo). No se confirmó un correo aparte para embargos.'),
  ('Bancoomeva', 'notificacionesfinanciera@coomeva.com.co', 'embargosbancoomeva@coomeva.com.co', 'Sitio oficial (directorio institucional y proceso de solicitudes).'),
  ('Bancoldex', 'notificacionesjudicialesyadministrativas@bancoldex.com', null, 'Sitio oficial del banco.')
  ) as v(n, j, e, o)
 where lower(btrim(b.nombre)) = lower(v.n)
   and b.correo_judicial is null and b.correo_embargos is null;

-- Entidades añadidas después (digitales, compañías de financiamiento y cooperativas). Fuente: respuestas de cada entidad
-- en expedientes de la Rama Judicial, no una página oficial: confirmar el correo antes de enviar. Sin datos para
-- RappiPay, Crezcamos, Giros y Finanzas, RCI Colombia, Credifamilia, Finanzauto, Confiar, Cotrafa, JFK y la Cooperativa
-- Financiera de Antioquia.
update public.bancos b
   set tipo = 'Entidad digital'
 where lower(btrim(b.nombre)) = 'lulo bank' and b.tipo = 'Banco';

update public.bancos b
   set correo_judicial = v.j,
       correo_embargos = v.e,
       observaciones = coalesce(b.observaciones, v.o)
  from (values
  ('Nu Colombia', null, 'oficiosautoridades@nu.com.co', 'Respuesta de la entidad en un expediente (2023); su política de cobranza lista también insolvencias@nu.com.co.'),
  ('Tuya', 'notificacionesjudiciales@tuya.com.co', null, 'Correo registrado para notificaciones según autos judiciales (2024). No se confirmó un correo aparte para embargos.'),
  ('Coltefinanciera', 'NotificacionJudicial@coltefinanciera.com.co', null, 'Oficio de la entidad a un juzgado (2021): puede estar desactualizado.'),
  ('Coofinep Cooperativa Financiera', 'juridica@coofinep.com', null, 'Dirección del certificado de Cámara de Comercio citada en un auto judicial (2021): confirmar.')
  ) as v(n, j, e, o)
 where lower(btrim(b.nombre)) = lower(v.n)
   and b.correo_judicial is null and b.correo_embargos is null;
