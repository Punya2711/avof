
import ExcelJS from 'exceljs';

const HEADERS = [
  'Order Id',
  'AWB',
  'Pickup type',
  'Pickup Name',
  'Pickup Contact',
  'Pickup Address Line 1',
  'Pickup Address Line 2',
  'Pickup City',
  'Pickup State',
  'Pickup Pincode',
  'Customer Name',
  'Customer Contact',
  'Alternate Customer Contact',
  'Customer Address Line 1',
  'Customer Address Line 2',
  'Customer City',
  'Customer State',
  'Customer Pincode',
  'Promised Delivery Date',
  'Quantity',
  'Actual Weight',
  'Volumetric Weight',
  'Declared Value',
  'Total Amount',
  'Cod Amount',
  'SKU',
  'Product Name',
  'Price',
  'Category',
  'Brand',
  'Seller Name',
  'Seller Address',
  'Seller State',
  'GSTIN Number',
  'HSN Code',
  'Invoice No',
  'SGST',
  'IGST',
  'CGST',
  'Total Tax',
  'Delivery Type',
  'Remarks',
  'Return Name',
  'Return Address Line 1',
  'Return Address Line 2',
  'Return City',
  'Return State',
  'Return Pincode',
  'Return Contact',
  'E-Way Bill',
  'Order Service',
  'Reseller Name',
];

const PICKUP = {
  name: 'AVANI Organic',
  contact: '7022299716',
  address1: 'Race Course Rd, near Laxmi Nursing Home',
  address2: 'PWD Colony, Rangoli Halla',
  city: 'Hassan',
  state: 'Karnataka',
  pincode: '573201',
};

const SELLER = {
  name: 'AVANI Organic',
  address:
    'Race Course Rd, near Laxmi Nursing Home, PWD Colony, Rangoli Halla, Hassan',
  state: 'Karnataka',
  gstin: '29FYSPS9577R1ZE',
};

const TEXT_COLUMNS = [
  'Order Id',
  'AWB',
  'Pickup Contact',
  'Pickup Pincode',
  'Customer Contact',
  'Alternate Customer Contact',
  'Customer Pincode',
  'SKU',
  'GSTIN Number',
  'HSN Code',
  'Invoice No',
  'E-Way Bill',
  'Return Pincode',
  'Return Contact',
];

const joinItems = (items, getter) =>
  items
    .map(getter)
    .filter(value => value !== undefined && value !== null && value !== '')
    .join(' | ');

const getQuantity = items =>
  items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);

const getWeight = items => {
  const total = items.reduce((sum, item) => {
    const weight = parseFloat(
      String(item.weight || '').replace(/[^\d.]/g, '')
    );

    return sum + (
      Number.isFinite(weight)
        ? weight * (Number(item.qty) || 0)
        : 0
    );
  }, 0);

  return total || '';
};

const getDeliveryType = order =>
  String(order.payment_method || '').toUpperCase() === 'COD'
    ? 'COD'
    : 'Prepaid';

const getExcelColumnName = columnNumber => {
  let columnName = '';
  let number = columnNumber;

  while (number > 0) {
    const remainder = (number - 1) % 26;
    columnName = String.fromCharCode(65 + remainder) + columnName;
    number = Math.floor((number - 1) / 26);
  }

  return columnName;
};

export async function createShadowfaxExcel(orders) {
  const workbook = new ExcelJS.Workbook();

  workbook.creator = 'AVANI Organic';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Shadowfax Bulk Orders');

  sheet.columns = HEADERS.map(header => ({
    header,
    key: header,
    width: Math.min(Math.max(header.length + 3, 18), 32),
  }));

  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).alignment = {
    vertical: 'middle',
    wrapText: true,
  };
  sheet.getRow(1).height = 32;

  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  for (const order of orders) {
    const items = order.items || [];
    const deliveryType = getDeliveryType(order);
    const isCod = deliveryType === 'COD';

    const row = {
      'Order Id': order.order_id || '',
      'AWB': order.shipping?.awb_number || '',

      'Pickup type': 'Seller',
      'Pickup Name': PICKUP.name,
      'Pickup Contact': PICKUP.contact,
      'Pickup Address Line 1': PICKUP.address1,
      'Pickup Address Line 2': PICKUP.address2,
      'Pickup City': PICKUP.city,
      'Pickup State': PICKUP.state,
      'Pickup Pincode': PICKUP.pincode,

      'Customer Name': order.name || '',
      'Customer Contact': order.phone || '',
      'Alternate Customer Contact': '',
      'Customer Address Line 1': order.address || '',
      'Customer Address Line 2': '',
      'Customer City': order.city || '',
      'Customer State': order.state || '',
      'Customer Pincode': order.pincode || '',

      'Promised Delivery Date': '',
      'Quantity': getQuantity(items),
      'Actual Weight': getWeight(items),
      'Volumetric Weight': 0,
      'Declared Value': order.total || 0,
      'Total Amount': order.total || 0,
      'Cod Amount': isCod ? (order.total || 0) : 0,

      'SKU': joinItems(items, item => item.sku),
      'Product Name': joinItems(items, item => item.name),
      'Price': joinItems(items, item => item.price),
      'Category': joinItems(items, item => item.category),
      'Brand': joinItems(items, item => item.brand),

      'Seller Name': SELLER.name,
      'Seller Address': SELLER.address,
      'Seller State': SELLER.state,
      'GSTIN Number': SELLER.gstin,

      'HSN Code': '',
      'Invoice No': '',
      'SGST': '',
      'IGST': '',
      'CGST': '',
      'Total Tax': '',

      'Delivery Type': deliveryType,
      'Remarks': order.notes || '',

      'Return Name': SELLER.name,
      'Return Address Line 1': PICKUP.address1,
      'Return Address Line 2': PICKUP.address2,
      'Return City': PICKUP.city,
      'Return State': PICKUP.state,
      'Return Pincode': PICKUP.pincode,
      'Return Contact': PICKUP.contact,

      'E-Way Bill': '',
      'Order Service': 'Regular',
      'Reseller Name': '',
    };

    const addedRow = sheet.addRow(row);

    // Keep phone numbers, pincodes and IDs as text.
    for (const header of TEXT_COLUMNS) {
      const cell = addedRow.getCell(header);

      cell.numFmt = '@';

      if (cell.value !== null && cell.value !== undefined && cell.value !== '') {
        cell.value = String(cell.value);
      }
    }
  }

  const lastColumn = getExcelColumnName(HEADERS.length);

  sheet.autoFilter = {
    from: 'A1',
    to: `${lastColumn}${orders.length + 1}`,
  };

  const buffer = await workbook.xlsx.writeBuffer();

  return Buffer.from(buffer);
}
