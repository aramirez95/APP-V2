/** Perfiles: administrador (todo), funcionario (todos los procesos, sin administración) y usuario (solo consulta lo que busca). */
export type RolUsuario = 'superadmin' | 'funcionario' | 'usuario';

/** Crear, modificar, eliminar e importar procesos de cualquier responsable. */
export const puedeModificar = (rol: RolUsuario | undefined): boolean => rol === 'superadmin' || rol === 'funcionario';

export const ETIQUETA_ROL: Record<RolUsuario, string> = {
  superadmin: 'Administrador',
  funcionario: 'Funcionario',
  usuario: 'Usuario',
};
