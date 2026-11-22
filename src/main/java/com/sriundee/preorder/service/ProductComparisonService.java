package com.sriundee.preorder.service;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.Normalizer;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ProductComparisonService {
    private final JdbcTemplate jdbc;
    private final Path sourceFile;

    public ProductComparisonService(JdbcTemplate jdbc,
            @Value("${product-comparison.source-file:D:/Downloads/sriundee_shop_PreOrder.xlsx}") String sourceFile) {
        this.jdbc = jdbc;
        this.sourceFile = Path.of(sourceFile);
    }

    public record CatalogProduct(int id, String name) {}
    public record Offer(int productId, String version, String cover) {}
    public record Reference(String sheet, int row) {}
    record SourceItem(String name, Reference reference) {}
    record Source(List<SourceItem> items, Map<String, Integer> sheetRows, Instant modifiedAt) {}
    public record ComparisonItem(Integer productId, String systemName, List<String> fileNames,
            List<Reference> references, int rowCount) {}
    public record VariantIssue(int productId, String productName, String message, List<Reference> references) {}
    public record Report(Instant checkedAt, String sourceFile, Instant sourceModifiedAt,
            Map<String, Integer> sheetRows, int sourceRows, int systemProducts,
            List<ComparisonItem> matched, List<ComparisonItem> missing,
            List<CatalogProduct> systemOnly, List<VariantIssue> variantIssues) {}

    // Names are mapped to catalogue names, never to IDs from a previous database snapshot.
    private static final Map<String, String> ALIASES = aliases();

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Report load() throws IOException {
        Source source = readSource();
        List<CatalogProduct> products = jdbc.query("""
                SELECT id_product, p_name FROM t_product WHERE p_delete = 'A' ORDER BY id_product
                """, (rs, row) -> new CatalogProduct(rs.getInt("id_product"), rs.getString("p_name")));
        List<Offer> offers = jdbc.query("""
                SELECT c.id_pro, v.v_name, c.c_name
                FROM t_cover c JOIN t_product p ON p.id_product = c.id_pro
                LEFT JOIN t_version v ON v.id_ver = c.id_ver
                WHERE p.p_delete = 'A' AND c.c_delete = 'A'
                """, (rs, row) -> new Offer(rs.getInt("id_pro"), rs.getString("v_name"), rs.getString("c_name")));
        return compare(products, offers, source);
    }

    Source readSource() throws IOException {
        if (!Files.isRegularFile(sourceFile)) {
            throw new IOException("ไม่พบไฟล์ Excel ต้นทาง กรุณาตรวจว่าไฟล์ยังอยู่ในตำแหน่งเดิม");
        }
        Instant modified = Files.getLastModifiedTime(sourceFile).toInstant();
        List<SourceItem> items = new ArrayList<>();
        Map<String, Integer> sheetRows = new LinkedHashMap<>();
        DataFormatter formatter = new DataFormatter(Locale.ROOT);
        formatter.setUseCachedValuesForFormulaCells(true);
        // Read a fresh, complete copy for every refresh; never export or modify the workbook.
        try (var workbook = WorkbookFactory.create(new ByteArrayInputStream(Files.readAllBytes(sourceFile)))) {
            if (workbook.getSheet("Orders") == null) {
                throw new IOException("ไฟล์ต้นทางไม่มีชีต Orders กรุณาตรวจรูปแบบไฟล์");
            }
            for (String sheetName : List.of("Orders", "ชีต5")) {
                var sheet = workbook.getSheet(sheetName);
                if (sheet == null) continue;
                String heading = "";
                String previousName = null;
                int count = 0;
                for (Row row : sheet) {
                    String text = cell(row, 2, formatter);
                    if (text.isBlank()) {
                        String title = cell(row, 0, formatter);
                        boolean headingOnly = !title.isBlank();
                        for (int col = 1; col < row.getLastCellNum() && headingOnly; col++) {
                            headingOnly = cell(row, col, formatter).isBlank();
                        }
                        if (headingOnly) { heading = title; previousName = null; }
                        continue;
                    }
                    if (text.equals("รายการสินค้า")) continue;
                    String firstLine = text.lines().findFirst().orElse("").strip();
                    String name;
                    if (firstLine.matches("^\\d+[.)]\\s.*")) {
                        if (previousName == null) {
                            throw new IOException("ไม่พบชื่อสินค้าของรายการต่อเนื่องใน " + sheetName + " แถว " + (row.getRowNum() + 1));
                        }
                        name = previousName;
                    } else { name = firstLine; previousName = name; }
                    if (heading.equals("JxJ 1st Mini Album 'DREAMSCAPE' [LUCKY DRAW]")
                            || heading.equals("ENHYPEN THE SIN : PARALLEL WORLD (LOCKET NECKLACE ver.)")) {
                        name = heading;
                    }
                    if (normalized(name).startsWith(normalized("LE SSERAFIM FIM'S CLUB HOLIDAY EXPRESS"))) {
                        name = "LE SSERAFIM FIM'S CLUB HOLIDAY EXPRESS OFFICIAL MERCH ONLINE🎄🚂";
                    }
                    items.add(new SourceItem(name, new Reference(sheetName, row.getRowNum() + 1)));
                    count++;
                }
                sheetRows.put(sheetName, count);
            }
        } catch (IOException ex) {
            throw ex;
        } catch (RuntimeException ex) {
            throw new IOException("อ่านไฟล์ Excel ไม่สำเร็จ กรุณาตรวจไฟล์ต้นทางแล้วลองใหม่", ex);
        }
        return new Source(items, sheetRows, modified);
    }

    private static String cell(Row row, int column, DataFormatter formatter) {
        return formatter.formatCellValue(row.getCell(column)).strip();
    }

    Report compare(List<CatalogProduct> products, List<Offer> offers, Source source) {
        Map<String, List<CatalogProduct>> byName = new LinkedHashMap<>();
        for (var product : products) {
            byName.computeIfAbsent(normalized(product.name()), key -> new ArrayList<>()).add(product);
        }
        Map<String, List<SourceItem>> groups = new LinkedHashMap<>();
        Map<String, CatalogProduct> groupProducts = new LinkedHashMap<>();
        Set<Integer> used = new LinkedHashSet<>();
        List<VariantIssue> issues = new ArrayList<>();
        for (var item : source.items()) {
            String name = normalized(item.name());
            List<CatalogProduct> matches = byName.get(name);
            if (matches == null && ALIASES.containsKey(name)) matches = byName.get(ALIASES.get(name));
            // Keep duplicate catalogue records visible; one source group may cover multiple IDs.
            if (matches != null) {
                for (var product : matches) {
                    String key = "id:" + product.id();
                    groups.computeIfAbsent(key, ignored -> new ArrayList<>()).add(item);
                    groupProducts.put(key, product);
                    used.add(product.id());
                }
            } else {
                groups.computeIfAbsent("name:" + name, ignored -> new ArrayList<>()).add(item);
            }
        }
        List<ComparisonItem> matched = new ArrayList<>();
        List<ComparisonItem> missing = new ArrayList<>();
        for (var entry : groups.entrySet()) {
            var product = groupProducts.get(entry.getKey());
            var rows = entry.getValue();
            var item = new ComparisonItem(product == null ? null : product.id(), product == null ? null : product.name(),
                    rows.stream().map(SourceItem::name).distinct().toList(),
                    rows.stream().map(SourceItem::reference).toList(), rows.size());
            if (product == null) missing.add(item); else matched.add(item);
            if (product != null) {
                var special = rows.stream().filter(row -> row.name().contains("(SPECIAL ver.)")).toList();
                boolean hasSpecial = normalized(product.name()).contains("specialver") || offers.stream()
                        .filter(offer -> offer.productId() == product.id())
                        .anyMatch(offer -> normalized(offer.version()).contains("special")
                                || normalized(offer.cover()).contains("special"));
                if (!special.isEmpty() && !hasSpecial) {
                    issues.add(new VariantIssue(product.id(), product.name(),
                            "ไฟล์ระบุ SPECIAL ver. แต่ยังไม่พบตัวเลือกชื่อ SPECIAL ในระบบ กรุณายืนยันชื่อเวอร์ชันก่อนเพิ่มข้อมูล",
                            special.stream().map(SourceItem::reference).toList()));
                }
            }
        }
        matched.sort(Comparator.comparing(ComparisonItem::productId));
        return new Report(Instant.now(), sourceFile.getFileName().toString(), source.modifiedAt(), source.sheetRows(),
                source.items().size(), products.size(), matched, missing,
                products.stream().filter(p -> !used.contains(p.id())).toList(), issues);
    }

    static String normalized(String value) {
        if (value == null) return "";
        String text = Normalizer.normalize(value, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replaceFirst("^\\[pre\\]\\s*|^พร้อมส่ง\\s*", "");
        StringBuilder result = new StringBuilder();
        text.codePoints().filter(Character::isLetterOrDigit).forEach(result::appendCodePoint);
        return result.toString();
    }

    private static Map<String, String> aliases() {
        Map<String, String> aliases = new LinkedHashMap<>();
        aliases.put("LNGSHOT OFFICIAL FANCLUB SHOTTIES", "LNGSHOT OFFICIAL FANCLUB SHOTTIES MEMBERSHIP & KIT [GLOBAL]");
        aliases.put("LISA [PRESS PLAY CD]", "LISA [PRESS PLAY] CD & LP");
        aliases.put("LISA EP [PRESS PLAY] LP", "LISA [PRESS PLAY] CD & LP");
        aliases.put("ITZY The 5th Fan Meeting 있지 믿지, 날자! “ALL IN, MIDZY”",
                "ITZY The 5th Fan Meeting 있지 믿지, 날자! “ALL IN, MIDZY” OFFICIAL MERCH (ONLINE) กลับแอร์✈️");
        aliases.put("LE SSERAFIM 2nd Single Album 'Made My Night' [YOUTUBE GIFT] MV",
                "LE SSERAFIM 2nd Single Album 'Made My Night' [YOUTUBE GIFT]");
        aliases.put("CHAERYEONG 1st Mini Album <Lovesick> (SPECIAL ver.)", "CHAERYEONG 1st Mini Album [Lovesick]");
        aliases.put("FLARE U 2ND MINI ALBUM [LOVEHOOD] [LUCKY DRAW]",
                "FLARE U 2ND MINI ALBUM [LOVEHOOD] MUSINSA [LUCKY DRAW]");
        Map<String, String> result = new LinkedHashMap<>();
        aliases.forEach((key, value) -> result.put(normalized(key), normalized(value)));
        return Map.copyOf(result);
    }
}
