package com.sriundee.preorder.service;

import java.time.LocalDate;
import java.time.DateTimeException;
import java.util.regex.Pattern;
import com.sriundee.preorder.dto.ProductImageDraft.ProductDetails;

/** Read explicit catalogue information without changing shop records or guessing missing dates. */
final class ProductDraftMetadata {
    private ProductDraftMetadata() {}
    static ProductDetails read(String raw) {
        return new ProductDetails(field(raw,"ชื่อศิลปิน|ศิลปิน|artist"), field(raw,"ประเภทสินค้า|ประเภท|product type|type"),
                field(raw,"ค่าย|สังกัด|label|agency"), date(field(raw,"วันที่ปิดรับ|ปิดรับ|end date|deadline")),
                date(field(raw,"วันที่กำหนดส่ง|กำหนดส่ง|วันที่จัดส่ง|วันจัดส่ง|send date|shipping date")));
    }
    static boolean metadataLine(String line) {
        return line.matches("(?iu)^(?:ชื่อศิลปิน|ศิลปิน|artist|ประเภทสินค้า|ประเภท|product type|type|ค่าย|สังกัด|label|agency|วันที่ปิดรับ|ปิดรับ|end date|deadline|วันที่กำหนดส่ง|กำหนดส่ง|วันที่จัดส่ง|วันจัดส่ง|send date|shipping date)\\s*[:：].*");
    }
    static ProductDetails merge(ProductDetails preferred, ProductDetails fallback) {
        if (preferred==null) return fallback;
        if (fallback==null) fallback=new ProductDetails(null,null,null,null,null);
        return new ProductDetails(first(preferred.artistName(),fallback.artistName()),first(preferred.typeName(),fallback.typeName()),
                first(preferred.groupName(),fallback.groupName()),first(date(preferred.endDate()),fallback.endDate()),first(date(preferred.sendDate()),fallback.sendDate()));
    }
    private static String first(String value,String fallback) { return value==null || value.isBlank()?fallback:value; }
    private static String field(String raw,String labels) {
        var match=Pattern.compile("(?imu)^\\s*(?:"+labels+")\\s*[:：]\\s*([^\\r\\n]{1,255})$").matcher(raw==null?"":raw);
        return match.find()?match.group(1).strip():null;
    }
    static String date(String text) {
        if (text==null) return null;
        String value=text.strip();
        for (int i=0;i<10;i++) value=value.replace((char)('๐'+i),(char)('0'+i));
        var iso=Pattern.compile("^(\\d{4})-(\\d{2})-(\\d{2})$").matcher(value);
        var thai=Pattern.compile("^(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})$").matcher(value);
        int year,month,day;
        if (iso.matches()) { year=Integer.parseInt(iso.group(1));month=Integer.parseInt(iso.group(2));day=Integer.parseInt(iso.group(3)); }
        else if (thai.matches()) { year=Integer.parseInt(thai.group(3));month=Integer.parseInt(thai.group(2));day=Integer.parseInt(thai.group(1)); }
        else return null;
        if(year>=2400)year-=543;
        if(year<1900 || year>2200)return null;
        try { return LocalDate.of(year,month,day).toString(); } catch(DateTimeException invalid) { return null; }
    }
}
