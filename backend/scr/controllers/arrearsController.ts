import { Request, Response } from 'express';
import * as arrearsService from '../services/arrearsService.js';

export const getArrears = async (req: Request, res: Response) => {
  try {
    console.log('📊 GET /api/arrears - Obteniendo morosos...');
    
    const { minMonths, status, sortBy } = req.query;
    
    const options = {
      minMonths: minMonths ? parseInt(minMonths as string) : undefined,
      status: status as string | undefined,
      sortBy: sortBy as 'debt' | 'months' | 'days' | undefined
    };

    const arrears = await arrearsService.getArrears(options);
    
    console.log(`✅ Morosos obtenidos: ${arrears.total_debtors} deudores, $${arrears.total_debt} total`);
    
    res.json({
      success: true,
      data: arrears
    });
  } catch (error: any) {
    console.error('❌ Error al obtener morosos:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error al obtener morosos'
    });
  }
};

export const getArrearsByProperty = async (req: Request, res: Response) => {
  try {
    const { propertyId } = req.params;
    console.log(`📊 GET /api/arrears/property/${propertyId} - Obteniendo moroso...`);

    const arrear = await arrearsService.getArrearsByProperty(propertyId);

    if (!arrear) {
      return res.status(404).json({
        success: false,
        error: 'No se encontró deuda para esta propiedad'
      });
    }

    console.log(`✅ Moroso obtenido: ${arrear.unit_number} - $${arrear.total_debt}`);
    
    res.json({
      success: true,
      data: arrear
    });
  } catch (error: any) {
    console.error('❌ Error al obtener moroso:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error al obtener moroso'
    });
  }
};

export const getArrearsStats = async (req: Request, res: Response) => {
  try {
    console.log('📊 GET /api/arrears/stats - Obteniendo estadísticas...');

    const stats = await arrearsService.getArrearsStats();

    console.log(`✅ Estadísticas obtenidas: ${stats.total_debtors} deudores`);
    
    res.json({
      success: true,
      data: stats
    });
  } catch (error: any) {
    console.error('❌ Error al obtener estadísticas:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Error al obtener estadísticas'
    });
  }
};
