package com.sriundee.preorder.service;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import com.fasterxml.jackson.databind.*;
import com.sriundee.preorder.dto.ProductImageDraft.ProductDetails;
import com.sriundee.preorder.service.LocalProductImageReader.ReadProgress;
import com.sriundee.preorder.service.LocalProductImageReader.ImageReadException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

class ProductDraftMetadataTest {
    @Test void explicitThaiMetadataIsSeparateFromOfferPrices() {
        var result=new ProductImageTextParser().parse("""
                ชื่อสินค้า: B1A4 2027 SEASON'S GREETINGS
                ศิลปิน: B1A4
                ประเภทสินค้า: ALBUM PRE-ORDER
                ค่าย: WM
                ปิดรับ: 25/11/2569
                กำหนดส่ง: 2027-01-04
                YES24
                Standard ver.
                บั้มละ650 (มัดจำ300)
                """);
        assertThat(result.productDetails()).isEqualTo(new ProductDetails("B1A4","ALBUM PRE-ORDER","WM","2026-11-25","2027-01-04"));
        assertThat(result.versions()).hasSize(1);
        assertThat(result.versions().getFirst().groups()).hasSize(1);
        assertThat(result.versions().getFirst().groups().getFirst().price()).isEqualByComparingTo("650");
        assertThat(result.withReadInfo("OCR","test").productDetails()).isEqualTo(result.productDetails());
    }
    @Test void datesAreNeverInventedFromInvalidOrIncompleteValues() {
        assertThat(ProductDraftMetadata.date("31/02/2569")).isNull();
        assertThat(ProductDraftMetadata.date("25/11")).isNull();
        assertThat(ProductDraftMetadata.date("release tomorrow")).isNull();
        assertThat(ProductDraftMetadata.date("๒๕/๑๑/๒๕๖๙")).isEqualTo("2026-11-25");
        assertThat(ProductDraftMetadata.read("YES24\nราคา650").artistName()).isNull();
    }
    @Test void aiImageAndTextBothReturnCompleteProductDetails() throws Exception {
        var ai=mock(AiApiSettingsService.class);var local=mock(LocalProductImageReader.class);var mapper=new ObjectMapper();
        when(ai.enabled(1)).thenReturn(true);
        when(local.normalizedImage(any())).thenReturn(new byte[]{1});
        var response=mapper.readTree("""
                {"productName":"B1A4 Album","productDetails":{"artistName":"B1A4","typeName":"ALBUM PRE-ORDER","groupName":"WM","endDate":"2026-11-25","sendDate":null},
                 "rawText":"B1A4 Album\\nYES24\\nStandard ver.\\nบั้มละ650 (มัดจำ300)",
                 "versions":[{"name":"Standard","groups":[{"name":"เดี่ยว","websites":["YES24"],"price":650,"deposit":300}]}]}
                """);
        when(ai.generateJson(eq(1),anyString(),nullable(byte[].class),nullable(String.class),any(JsonNode.class),any())).thenReturn(response);
        var pipeline=new ProductImageAiReader(ai,local,mapper);
        var image=pipeline.read(1,new MockMultipartFile("image",new byte[]{1}),new ReadProgress());
        var text=pipeline.parse(1,"B1A4 Album\nYES24\nราคา650 (มัดจำ300)",new ReadProgress());
        assertThat(image.productDetails().artistName()).isEqualTo("B1A4");
        assertThat(text.productDetails()).isEqualTo(image.productDetails());
        assertThat(text.readSource()).isEqualTo("AI");
        assertThat(text.versions().getFirst().groups().getFirst().price()).isEqualByComparingTo("650");
        verify(ai).generateJson(eq(1),contains("artistName"),isNull(),isNull(),argThat(schema->schema.at("/properties/productDetails/properties/artistName").isObject()),any());
    }
    @Test void metadataOnlyAiResponseCanStillPopulateTheForm() throws Exception {
        var ai=mock(AiApiSettingsService.class);var mapper=new ObjectMapper();
        when(ai.enabled(1)).thenReturn(true);
        when(ai.generateJson(eq(1),anyString(),isNull(),isNull(),any(),any())).thenReturn(mapper.readTree("""
                {"productName":"B1A4 Album","rawText":"ศิลปิน: B1A4","versions":[],"productDetails":{"artistName":"B1A4","typeName":null,"groupName":null,"endDate":null,"sendDate":null}}
                """));
        var result=new ProductImageAiReader(ai,mock(LocalProductImageReader.class),mapper).parse(1,"ศิลปิน: B1A4",new ReadProgress());
        assertThat(result.productDetails().artistName()).isEqualTo("B1A4");
        assertThat(result.versions()).isEmpty();
    }
    @Test void disabledAiUsesExplicitMetadataRulesAndCancelledTextNeverStartsAnAiCall() {
        var ai=mock(AiApiSettingsService.class);
        var pipeline=new ProductImageAiReader(ai,mock(LocalProductImageReader.class),new ObjectMapper());
        assertThat(pipeline.parse(1,"ศิลปิน: B1A4\nประเภท: ALBUM PRE-ORDER",new ReadProgress()).productDetails().artistName()).isEqualTo("B1A4");
        var cancelled=new ReadProgress();cancelled.cancel();
        assertThatThrownBy(()->pipeline.parse(1,"ศิลปิน: B1A4",cancelled)).isInstanceOf(ImageReadException.class);
        verify(ai,never()).generateJson(anyInt(),anyString(),any(),any(),any(),any());
    }
}
